-- =====================================================================
-- FileTransfer: шардирование базы данных на кластере Citus
-- =====================================================================
-- Скрипт идемпотентный: повторный запуск безопасен (уже сделанное пропускается).
-- Запускается после создания схемы Hibernate (сервис/Job db-schema) и старта
-- всех узлов Citus.--
-- Параметры psql (-v имя=значение):
--   coordinator       хост координатора, как его видят worker-узлы (по умолчанию db)
--   coordinator_port  порт координатора (по умолчанию 5432)
--   workers           список worker-узлов через запятую
--                     (по умолчанию db-worker-1,db-worker-2,db-worker-3)
--
-- Модель шардирования (colocation по owner_id):
--   users           reference table — реплика на каждом узле
--   files           distributed by owner_id
--   shares          distributed by owner_id, colocated с files (FK (file_id, owner_id))
--   vault_entries   distributed by owner_id
--   download_tasks  distributed by owner_id
--
-- Все данные одного пользователя (файлы, ссылки, пароли, задачи скачивания)
-- лежат на одном шарде: выборки списков пользователя идут ровно на один worker.
--
-- Порядок шагов важен: Citus автоматически добавляет в метаданные таблицы,
-- у которых есть FK на reference-таблицу (а такие «local»-таблицы с identity-
-- колонками нельзя изменять). Поэтому сначала готовим все таблицы (снимаем FK
-- на users, приводим PK к (id, owner_id)), затем создаём reference-таблицу users,
-- распределяем таблицы и возвращаем FK уже на распределённые таблицы.
-- =====================================================================

\set ON_ERROR_STOP on

\if :{?coordinator}
\else
\set coordinator db
\endif
\if :{?coordinator_port}
\else
\set coordinator_port 5432
\endif
\if :{?workers}
\else
\set workers db-worker-1,db-worker-2,db-worker-3
\endif

SELECT set_config('ft.coordinator', :'coordinator', false);
SELECT set_config('ft.coordinator_port', :'coordinator_port', false);
SELECT set_config('ft.workers', :'workers', false);

-- ---------------------------------------------------------------------
-- 1. Проверяем, что Hibernate уже создал таблицы
-- ---------------------------------------------------------------------
-- Ждать появления таблиц внутри DO-блока нельзя: он работает со снимком,
-- взятым на старте блока, и не видит таблицы, созданные после его запуска.
-- Поэтому ожидание таблиц — на стороне вызывающей оболочки: в compose
-- db-shard-init ждёт завершения db-schema до запуска этого скрипта —
-- depends_on: condition: service_completed_successfully.
DO $$
BEGIN
    IF to_regclass('public.users') IS NULL
       OR to_regclass('public.files') IS NULL
       OR to_regclass('public.shares') IS NULL
       OR to_regclass('public.vault_entries') IS NULL
       OR to_regclass('public.download_tasks') IS NULL THEN
        RAISE EXCEPTION 'Схема БД не создана: сначала должен отработать сервис db-schema';
    END IF;
END $$;

-- ---------------------------------------------------------------------
-- 2. Регистрируем координатор и worker-узлы в метаданных Citus
-- ---------------------------------------------------------------------
DO $$
DECLARE
    w text;
    coord text := current_setting('ft.coordinator');
    coord_port integer := current_setting('ft.coordinator_port')::integer;
    workers_count integer;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_dist_node WHERE groupid = 0 AND noderole = 'primary') THEN
        PERFORM citus_set_coordinator_host(coord, coord_port);
    END IF;

    FOREACH w IN ARRAY string_to_array(current_setting('ft.workers'), ',') LOOP
        w := btrim(w);
        CONTINUE WHEN w = '';
        IF NOT EXISTS (
            SELECT 1 FROM pg_dist_node
            WHERE nodename = w AND nodeport = 5432 AND noderole = 'primary'
        ) THEN
            PERFORM citus_add_node(w, 5432);
        END IF;
    END LOOP;

    SELECT count(*) INTO workers_count
    FROM pg_dist_node
    WHERE groupid <> 0 AND noderole = 'primary' AND isactive;

    IF workers_count < 1 THEN
        RAISE EXCEPTION 'Citus: не зарегистрировано ни одного активного worker-узла';
    END IF;
    RAISE NOTICE 'Citus: координатор %, активных worker-узлов: %', coord, workers_count;
END $$;

-- ---------------------------------------------------------------------
-- 3. shares: подготовка к распределению (пока обычная локальная таблица).
--    owner_id = владелец файла; PK (id, owner_id) и UNIQUE (token, owner_id)
--    включают колонку распределения; старый FK на files(id) снимается —
--    после распределения будет составной FK (file_id, owner_id) -> files(id, owner_id).
-- ---------------------------------------------------------------------
DO $$
DECLARE
    c record;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_dist_partition WHERE logicalrelid = 'public.shares'::regclass AND partmethod = 'h') THEN
        RETURN; -- уже распределена по owner_id
    END IF;

    ALTER TABLE public.shares ADD COLUMN IF NOT EXISTS owner_id bigint;

    -- для строк, созданных до шардирования
    EXECUTE 'UPDATE public.shares s SET owner_id = f.owner_id FROM public.files f '
         || 'WHERE s.owner_id IS NULL AND s.file_id = f.id';
    ALTER TABLE public.shares ALTER COLUMN owner_id SET NOT NULL;

    -- PK(id), UNIQUE(token) и FK(file_id) не включают колонку распределения —
    -- Citus не поддерживает такие ограничения на распределённых таблицах
    FOR c IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'public.shares'::regclass AND contype IN ('p', 'u', 'f')
    LOOP
        EXECUTE 'ALTER TABLE public.shares DROP CONSTRAINT ' || quote_ident(c.conname);
    END LOOP;

    ALTER TABLE public.shares ADD CONSTRAINT shares_pkey PRIMARY KEY (id, owner_id);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_shares_token_owner ON public.shares (token, owner_id);
    CREATE INDEX IF NOT EXISTS idx_shares_file ON public.shares (file_id);
END $$;

-- ---------------------------------------------------------------------
-- 4. files / vault_entries / download_tasks: подготовка к распределению.
--    FK на users снимаем до создания reference-таблицы (вернём на шаге 7),
--    PK (id) -> (id, owner_id), индекс по owner_id для маршрутизации на шард.
-- ---------------------------------------------------------------------
DO $$
DECLARE
    t text;
    c record;
    pk_name text;
    pk_cols integer;
BEGIN
    FOREACH t IN ARRAY ARRAY['files', 'vault_entries', 'download_tasks'] LOOP
        IF EXISTS (SELECT 1 FROM pg_dist_partition WHERE logicalrelid = ('public.' || t)::regclass AND partmethod = 'h') THEN
            CONTINUE; -- уже распределена
        END IF;

        FOR c IN
            SELECT conname FROM pg_constraint
            WHERE conrelid = ('public.' || t)::regclass
              AND contype = 'f'
              AND confrelid = 'public.users'::regclass
        LOOP
            EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', t, c.conname);
        END LOOP;

        SELECT conname, array_length(conkey, 1)
          INTO pk_name, pk_cols
          FROM pg_constraint
         WHERE conrelid = ('public.' || t)::regclass AND contype = 'p';

        IF pk_name IS NOT NULL AND pk_cols = 1 THEN
            EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', t, pk_name);
            pk_name := NULL;
        END IF;
        IF pk_name IS NULL THEN
            EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I PRIMARY KEY (id, owner_id)', t, t || '_pkey');
        END IF;

        EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (owner_id)', 'idx_' || t || '_owner', t);
    END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 5. users — справочная таблица (reference table), реплицируется на все узлы
-- ---------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_dist_partition WHERE logicalrelid = 'public.users'::regclass) THEN
        PERFORM create_reference_table('public.users');
    END IF;
END $$;

-- ---------------------------------------------------------------------
-- 5a. Расширение колонки периода трафика: раньше хранился месяц (YYYY-MM, 7),
--     теперь сутки (YYYY-MM-DD, 10). Идемпотентно, для уже существующих БД.
-- ---------------------------------------------------------------------
DO $$
DECLARE
    len integer;
BEGIN
    SELECT character_maximum_length INTO len
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'traffic_period';
    IF len IS NOT NULL AND len < 10 THEN
        ALTER TABLE public.users ALTER COLUMN traffic_period TYPE varchar(10);
    END IF;
END $$;

-- ---------------------------------------------------------------------
-- 6. Распределяем таблицы по owner_id: один тип колонки (bigint) и одинаковый
--    набор worker-узлов дают общую colocation-группу — таблицы одного
--    пользователя лежат на одном шарде и джойнятся локально.
-- ---------------------------------------------------------------------
DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['files', 'vault_entries', 'download_tasks', 'shares'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_dist_partition WHERE logicalrelid = ('public.' || t)::regclass AND partmethod = 'h') THEN
            PERFORM create_distributed_table('public.' || t, 'owner_id');
        END IF;
    END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 7. Возвращаем FK на распределённые таблицы:
--    owner_id -> users(id) (distributed -> reference) и
--    shares(file_id, owner_id) -> files(id, owner_id) (colocated distributed).
-- ---------------------------------------------------------------------
DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['files', 'vault_entries', 'download_tasks'] LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = ('public.' || t)::regclass
              AND contype = 'f'
              AND confrelid = 'public.users'::regclass
        ) THEN
            EXECUTE format(
                'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (owner_id) REFERENCES public.users (id)',
                t, 'fk_' || t || '_owner'
            );
        END IF;
    END LOOP;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.shares'::regclass AND conname = 'fk_shares_file_owner'
    ) THEN
        ALTER TABLE public.shares
            ADD CONSTRAINT fk_shares_file_owner
            FOREIGN KEY (file_id, owner_id) REFERENCES public.files (id, owner_id);
    END IF;
END $$;

-- ---------------------------------------------------------------------
-- 8. Итоговая проверка конфигурации шардирования
-- ---------------------------------------------------------------------
DO $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT logicalrelid::regclass AS tbl,
               CASE WHEN partmethod = 'n' THEN '(reference)'
                    ELSE column_to_column_name(logicalrelid, partkey) END AS dist_col
          FROM pg_dist_partition
         WHERE logicalrelid IN ('public.users'::regclass, 'public.files'::regclass,
                                'public.shares'::regclass, 'public.vault_entries'::regclass,
                                'public.download_tasks'::regclass)
         ORDER BY 1
    LOOP
        RAISE NOTICE 'Citus: % -> %', r.tbl, r.dist_col;
    END LOOP;
END $$;
