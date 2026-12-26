export function formatSize(bytes) {
    if (bytes == null) return "";
    if (bytes >= 1024 * 1024 * 1024) return (bytes / (1024 * 1024 * 1024)).toFixed(1) + " ГБ";
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " МБ";
    if (bytes >= 1024) return (bytes / 1024).toFixed(1) + " КБ";
    return bytes + " Б";
}

// Насколько собственное сжатие FTC1 уменьшило файл на диске, в процентах.
// null — данных о сжатии нет (старый файл) или сжатие ничего не дало.
export function compressionPercent(originalSize, storedSize) {
    if (storedSize == null || originalSize == null) return null;
    const original = Number(originalSize);
    const stored = Number(storedSize);
    if (!Number.isFinite(original) || !Number.isFinite(stored)) return null;
    if (original <= 0 || stored >= original) return null;
    return Math.max(1, Math.round((1 - stored / original) * 100));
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

// Объём трафика/лимита: «0 ГБ», «120 МБ», «12,3 ГБ».
// Ноль показываем в гигабайтах, чтобы полоска трафика читалась как «0 ГБ из 10 ГБ».
export function formatTraffic(bytes) {
    if (bytes == null) return "";
    const value = Number(bytes);
    if (!Number.isFinite(value) || value <= 0) return "0 ГБ";
    const gb = value / (1024 * 1024 * 1024);
    if (gb >= 1) {
        const rounded = Math.round(gb * 10) / 10;
        return `${rounded.toLocaleString("ru-RU")} ГБ`;
    }
    const mb = value / (1024 * 1024);
    if (mb >= 1) return `${Math.round(mb)} МБ`;
    const kb = value / 1024;
    if (kb >= 1) return `${Math.round(kb)} КБ`;
    return `${Math.round(value)} Б`;
}
