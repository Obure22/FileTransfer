# FileTransfer

Файлообменник с ограниченным временем жизни файлов (ВКР).

Пользователь регистрируется, загружает файлы с указанием срока хранения (в минутах), скачивает, переименовывает и удаляет свои файлы, а также создаёт публичные ссылки на скачивание с ограниченным сроком действия. Истёкшие файлы автоматически удаляются фоновым сервисом.

Дополнительно можно **скачать файл по ссылке**: пользователь вставляет URL, отдельный сервис `downloader` в фоне скачивает файл или архив и кладёт его в файлы пользователя (с тем же сроком хранения). Тяжёлая сетевая работа вынесена в отдельный контейнер, основной backend только ведёт задачи и отдаёт готовые файлы.

## Стек

- **Бэкенд:** Java 25, Spring Boot 3.5, PostgreSQL 15, JWT (в HttpOnly-cookie), BCrypt, Lombok, Maven
- **Сервис скачивания по ссылке:** Node.js 22 (без внешних зависимостей), отдельный контейнер `downloader`
- **Фронтенд:** Next.js 16 (App Router), React 19
- **Инфраструктура:** Docker Compose (backend + downloader + db + frontend)

## Запуск

1. Установить Docker Desktop.
2. Создать `.env` в корне проекта по образцу `.env.example`:

   ```
   DB_NAME=filedb
   DB_USER=fileuser
   DB_PASSWORD=<длинный пароль>
   FILES_STORAGE=/uploads
   JWT_SECRET=<случайная строка не короче 32 символов>
   DOWNLOADER_TOKEN=<случайная строка — общий секрет backend и downloader>
   ```

   Необязательно: `DOWNLOADER_CONCURRENCY` (по умолчанию 2), `DOWNLOADER_MAX_FILE_SIZE_MB` (по умолчанию 1024).

3. Собрать и запустить:

   ```
   docker compose up --build
   ```

   Фронтенд: http://localhost:3000, API: http://localhost:8080

**Локально без Docker:** JDK 25 + PostgreSQL; переменные окружения `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD`, `FILE_STORAGE_LOCATION`, `JWT_SECRET`, `DOWNLOADER_URL`, `DOWNLOADER_TOKEN`; бэкенд — `./mvnw spring-boot:run`, фронтенд — `cd Frontend/my-app && npm install && npm run dev`. Для скачивания по ссылке дополнительно запустить `cd downloader && INTERNAL_TOKEN=... DOWNLOAD_DIR=... node src/server.js`.

## API

Все эндпоинты требуют авторизацию (cookie `token`), кроме отмеченных «публичный».

| Метод | Путь | Описание |
|-------|------|----------|
| POST | `/api/login` | Вход: `username`, `password` (form-data). Ставит JWT-cookie (публичный) |
| POST | `/api/logout` | Выход: очищает cookie |
| POST | `/api/users/register` | Регистрация: `username`, `email`, `password` (публичный) |
| GET | `/api/users/me` | Данные текущего пользователя (без пароля) |
| POST | `/api/upload` | Загрузка файла: `file`, `timeLength` (минуты хранения) |
| GET | `/api/files/user` | Список файлов текущего пользователя |
| GET | `/api/files/{id}/info` | Информация о файле (только владелец) |
| GET | `/api/files/{id}` | Скачать файл (только владелец) |
| PATCH | `/api/files/{id}?newName=...` | Переименовать файл (только владелец) |
| DELETE | `/api/files/{id}` | Удалить файл (только владелец) |
| POST | `/api/files/{id}/share?minutes=N` | Создать публичную ссылку, возвращает `{token, url}` |
| GET | `/api/share/{token}` | Скачать файл по публичной ссылке (публичный) |
| POST | `/api/downloads` | Запустить фоновое скачивание по ссылке: JSON `{url, timeLength}` |
| GET | `/api/downloads` | Задачи скачивания текущего пользователя (статус, прогресс, ошибка) |
| DELETE | `/api/downloads/{id}` | Отменить активную загрузку или убрать задачу из списка |
| POST | `/api/internal/downloads/{id}/status` | Внутренний callback от `downloader` (заголовок `X-Internal-Token`, наружу не предназначен) |

## Как работает скачивание по ссылке

1. Фронтенд отправляет `POST /api/downloads` с `url` и `timeLength` (минуты хранения).
2. Backend создаёт задачу в таблице `download_tasks` (`QUEUED`) и вызывает `downloader` по внутренней сети (`POST /jobs`).
3. `downloader` проверяет ссылку и ставит загрузку в очередь (не более `MAX_CONCURRENT_DOWNLOADS` одновременно). Файл качается во временный файл, затем атомарно переименовывается в `<uuid>` в общем volume `uploads`.
4. По ходу загрузки и по завершении `downloader` присылает callback на `/api/internal/downloads/{id}/status` с общим секретом `DOWNLOADER_TOKEN`.
5. При статусе `DONE` backend проверяет файл в хранилище и создаёт обычную запись файла пользователя (`files`) со сроком жизни `timeLength`; файл сразу появляется в «Моих файлах».
6. Фронтенд опрашивает `GET /api/downloads`, пока есть активные задачи, и показывает прогресс/ошибки.

Ограничения и защита:

- только ссылки `http://` и `https://` (без логина/пароля в URL);
- защита от SSRF: домен резолвится до подключения, все полученные адреса проверяются на приватные/служебные диапазоны (loopback, 10/8, 172.16/12, 192.168/16, 169.254/16, link-local, ULA и т.д.), подключение идёт строго на проверенный IP, каждый редирект проверяется заново;
- лимит размера файла `DOWNLOADER_MAX_FILE_SIZE_MB` (по умолчанию 1024 МБ), таймауты подключения/простоя, ограничение числа редиректов;
- не более 3 активных задач скачивания на пользователя, срок хранения — до 525600 минут (1 год);
- имя файла очищается от путей и управляющих символов; на диске файл хранится под UUID;
- порт `downloader` не публикуется наружу — сервис доступен только из сети compose;
- если `downloader` перезапустился и не прислал финальный статус, задача помечается ошибкой (watchdog) и не висит вечно.

## Структура

```
src/main/java/Tpu_8K31/uploadingfiles/
  security/   — JWT, вход/выход, конфигурация Spring Security
  user/       — пользователи, регистрация, профиль
  files/      — загрузка, скачивание, переименование, share-ссылки
  downloads/  — задачи скачивания по ссылке, клиент downloader, callback
  filescleanup/ — автоочистка истёкших файлов (раз в минуту)
  storage/    — хранение файлов на диске (имя на диске — UUID)
  exception/  — глобальная обработка ошибок
downloader/   — отдельный сервис фонового скачивания по ссылке (Node.js, свой Dockerfile)
  src/server.js     — HTTP API: POST /jobs, GET/DELETE /jobs/{id}, GET /health
  src/jobs.js       — очередь задач, прогресс, callback-и в backend
  src/fetchToFile.js — потоковая загрузка, редиректы, имя файла, лимиты
  src/ssrf.js       — проверка URL и IP (защита от SSRF)
  test/             — тесты (node --test)
Frontend/my-app/app/
  login/, register/ — вход и регистрация
  userFiles/        — список файлов, загрузка, скачивание по ссылке, действия
  userFile/[id]/    — страница одного файла
  share/[token]/    — скачивание по публичной ссылке
  profile/          — профиль
```

## Тесты

- `cd downloader && node --test` — тесты загрузчика (SSRF, имена файлов, редиректы, лимиты, отмена, callback-и).
- `./mvnw test` — тесты бэкенда.

## Безопасность

- Пароли — BCrypt; JWT в HttpOnly-cookie с SameSite=Strict, время жизни 1 час.
- JWT-секрет, пароль БД и `DOWNLOADER_TOKEN` — только через переменные окружения (`.env` не в репозитории).
- API не отдаёт хеши паролей; список всех пользователей и файлов удалён.
- Скачивание/удаление/переименование доступны только владельцу файла.
- На диске файл хранится под UUID-именем (защита от path traversal), оригинальное имя — в БД и в `Content-Disposition`.
- Публичная ссылка работает по случайному токену с ограниченным сроком.
- Внутренний callback-эндпоинт требует `X-Internal-Token`; без совпадения токена возвращается 401.
- Скачивание по ссылке защищено от SSRF (включая DNS-rebinding и редиректы на внутренние адреса).
