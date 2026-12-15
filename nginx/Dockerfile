# Балансировщик нагрузки FileTransfer (nginx).
# Конфигурация — шаблон: официальный entrypoint nginx подставляет в него
# переменные окружения (NGINX_RESOLVER, BACKEND_UPSTREAM, FRONTEND_UPSTREAM).
FROM nginx:1.27-alpine

COPY templates/ /etc/nginx/templates/
