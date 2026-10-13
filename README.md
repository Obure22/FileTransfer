# FileTransfer

Файлообменник с ограниченным временем жизни файлов (ВКР).

Пользователь регистрируется, загружает файлы с указанием срока хранения (в минутах), скачивает, переименовывает и удаляет свои файлы, а также создаёт публичные ссылки на скачивание с ограниченным сроком действия. Истёкшие файлы автоматически удаляются фоновым сервисом.

## Стек

- **Бэкенд:** Java 25, Spring Boot 3.5, PostgreSQL 15, JWT (в HttpOnly-cookie), BCrypt, Lombok, Maven
- **Фронтенд:** Next.js 16 (App Router), React 19
- **Инфраструктура:** Docker Compose (backend + db + frontend)

## Запуск

1. Установить Docker Desktop.
2. Создать `.env` в корне проекта по образцу `.env.example`:

   ```
   DB_NAME=filedb
   DB_USER=fileuser
   DB_PASSWORD=<надёжный пароль>
   FILES_STORAGE=/uploads
   JWT_SECRET=<случайная строка не короче 32 символов>
   ```

3. Собрать и запустить:

   ```
   docker compose up --build
   ```

   Фронтенд: http://localhost:3000, API: http://localhost:8080

**Локально без Docker:** JDK 25 + PostgreSQL; переменные окружения `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD`, `FILE_STORAGE_LOCATION`, `JWT_SECRET`; бэкенд — `./mvnw spring-boot:run`, фронтенд — `cd Frontend/my-app && npm install && npm run dev`.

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

## Структура

```
src/main/java/Tpu_8K31/uploadingfiles/
  security/   — JWT, вход/выход, конфигурация Spring Security
  user/       — пользователи, регистрация, профиль
  files/      — загрузка, скачивание, переименование, share-ссылки
  filescleanup/ — автоочистка истёкших файлов (раз в минуту)
  storage/    — хранение файлов на диске (имя на диске — UUID)
  exception/  — глобальная обработка ошибок
Frontend/my-app/app/
  login/, register/ — вход и регистрация
  userFiles/        — список файлов, загрузка, действия
  userFile/[id]/    — страница одного файла
  share/[token]/    — скачивание по публичной ссылке
  profile/          — профиль
```

## Безопасность

- Пароли — BCrypt; JWT в HttpOnly-cookie с SameSite=Strict, время жизни 1 час.
- JWT-секрет и пароль БД — только через переменные окружения (`.env` не в репозитории).
- API не отдаёт хеши паролей; список всех пользователей и файлов удалён.
- Скачивание/удаление/переименование доступны только владельцу файла.
- На диске файл хранится под UUID-именем (защита от path traversal), оригинальное имя — в БД и в `Content-Disposition`.
- Публичная ссылка работает по случайному токену с ограниченным сроком.
