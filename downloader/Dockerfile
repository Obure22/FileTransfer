# Фоновый сервис скачивания файлов по ссылке (FileTransfer downloader).
# Работает во внутренней сети compose, наружу порт не публикуется.

FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

# UID 10001 совпадает с пользователем backend-образа, чтобы оба контейнера
# могли читать и удалять файлы в общем volume /uploads.
RUN addgroup -g 10001 app \
    && adduser -D -u 10001 -G app -h /app app \
    && mkdir -p /uploads \
    && chown -R app:app /app /uploads

COPY --chown=app:app package.json ./
COPY --chown=app:app src ./src

USER app
EXPOSE 8000

CMD ["node", "src/server.js"]
