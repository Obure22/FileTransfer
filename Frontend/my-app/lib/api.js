// Единый клиент для запросов к API.
// Базовый адрес берётся из переменной окружения NEXT_PUBLIC_API_URL,
// поэтому проект не привязан к http://localhost:8080.
export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";

// Обёртка над fetch: всегда отправляет cookie с токеном и
// при 401/403 (нет токена или истёк) переводит на страницу входа.
export async function apiFetch(path, options = {}) {
    const res = await fetch(`${API_URL}${path}`, {
        credentials: "include",
        ...options,
    });

    const isPublic = path.startsWith("/api/share") ||
        path === "/api/login" || path === "/api/users/register" || path === "/api/logout";

    if (!res.ok && (res.status === 401 || res.status === 403) && !isPublic && typeof window !== "undefined") {
        window.location.href = "/login";
    }
    return res;
}
