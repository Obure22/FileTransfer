export function formatSize(bytes) {
    if (bytes == null) return "";
    if (bytes >= 1024 * 1024 * 1024) return (bytes / (1024 * 1024 * 1024)).toFixed(1) + " ГБ";
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " МБ";
    if (bytes >= 1024) return (bytes / 1024).toFixed(1) + " КБ";
    return bytes + " Б";
}

// Сервер хранит даты в UTC и отдаёт LocalDateTime без зоны (например, 2026-12-14T12:49:23.123).
// Добавляем Z, чтобы браузер перевёл время в локальный часовой пояс пользователя.
export function parseServerDate(iso) {
    if (!iso) return null;
    let value = String(iso).trim();
    if (!/([zZ]|[+-]\d{2}:?\d{2})$/.test(value)) {
        value += "Z";
    }
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(iso) {
    const date = parseServerDate(iso);
    if (!date) return "";
    return date.toLocaleString("ru-RU");
}
