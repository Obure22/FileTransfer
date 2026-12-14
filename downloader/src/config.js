// Настройки сервиса берутся из переменных окружения (см. compose.yaml).
function positiveInt(value, fallback) {
    const parsed = Number.parseInt(value ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(env = process.env) {
    return {
        port: positiveInt(env.PORT, 8000),
        downloadDir: env.DOWNLOAD_DIR || "/uploads",
        token: env.INTERNAL_TOKEN || "",
        callbackUrl: (env.BACKEND_CALLBACK_URL || "http://backend:8080/api/internal/downloads").replace(/\/+$/, ""),
        maxConcurrent: positiveInt(env.MAX_CONCURRENT_DOWNLOADS, 2),
        maxFileSizeBytes: positiveInt(env.MAX_FILE_SIZE_MB, 1024) * 1024 * 1024,
        connectTimeoutMs: positiveInt(env.CONNECT_TIMEOUT_MS, 15000),
        idleTimeoutMs: positiveInt(env.IDLE_TIMEOUT_MS, 60000),
        maxRedirects: positiveInt(env.MAX_REDIRECTS, 10),
        callbackRetries: positiveInt(env.CALLBACK_RETRIES, 5),
        // Только для локальных тестов: разрешает скачивание с localhost/приватных адресов.
        allowPrivateHosts: String(env.ALLOW_PRIVATE_HOSTS || "").toLowerCase() === "true",
    };
}
