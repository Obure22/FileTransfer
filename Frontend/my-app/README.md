# FileTransfer — фронтенд

Веб-интерфейс FileTransfer: Next.js 16 (App Router), React 19, JavaScript (JSX).

## Запуск

```bash
npm install
npm run dev      # http://localhost:3000
npm run lint
npx next build --webpack
```

Адрес API задаётся переменной окружения `NEXT_PUBLIC_API_URL` (по умолчанию `http://localhost:8080`).

## Языки интерфейса

Поддерживаются 8 языков: русский (исходный и язык по умолчанию), английский, испанский, немецкий, французский, португальский, китайский и японский.

- Кнопка выбора языка находится в шапке на каждой странице (`app/LanguageSwitcher.jsx`).
- Выбранный язык сохраняется в `localStorage` и cookie `ft_lang`; cookie читает сервер, чтобы `<html lang>` и `generateMetadata` сразу были на нужном языке.
- Начальный язык берётся из сохранённого выбора, затем из локали браузера (`navigator.languages` на клиенте, `Accept-Language` на сервере), а если локаль не поддерживается — используется русский.
- Словари лежат в `lib/i18n/dictionaries/` (`ru.js`, `en.js`, `es.js`, `de.js`, `fr.js`, `pt.js`, `zh.js`, `ja.js`); набор ключей и плейсхолдеров во всех словарях должен совпадать.
- Новые строки добавляйте в словари и получайте через `useI18n()` из `app/LanguageProvider.jsx` (`t("key", { param })`); размеры, трафик и даты форматируйте через возвращаемые хуком `formatSize`, `formatTraffic`, `formatDate`.
