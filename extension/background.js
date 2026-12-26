// Service worker расширения FileTransfer.
// Принимает выбранную на странице кнопку, перехватывает запущенную ею загрузку
// (chrome.downloads.onCreated), отменяет её в браузере и отправляет URL на скачивание в FileTransfer.
// Токен из профиля хранится в chrome.storage.local; адрес API и срок хранения фиксированы.

const SERVER_URL = "http://localhost:8080";
const TIME_LENGTH_MINUTES = 60;

// Сколько действует выбор кнопки (мс), пока расширение перехватывает загрузки с вкладки
const CAPTURE_TTL_MS = 10 * 60 * 1000;
const CAPTURE_KEY = "ftCapture";
const MAX_URL_LENGTH = 2048;

// Долгоживущий токен не должен быть доступен content-скриптам на произвольных
// страницах: хранилище расширения открыто только доверенным контекстам (popup,
// service worker). В старых браузерах вызова setAccessLevel нет — пропускаем.
try {
    if (chrome.storage?.local?.setAccessLevel) {
        chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }).catch(() => {});
    }
} catch {
    /* хранилище недоступно */
}

// Пропускаем только абсолютные http(s)-ссылки разумной длины
function normalizeHttpUrl(raw) {
    if (typeof raw !== "string") return null;
    const value = raw.trim();
    if (!value || value.length > MAX_URL_LENGTH) return null;
    try {
        const url = new URL(value);
        if (url.protocol !== "http:" && url.protocol !== "https:") return null;
        return url.href;
    } catch {
        return null;
    }
}

async function loadToken() {
    const stored = await chrome.storage.local.get({ token: "" });
    return String(stored.token || "").trim();
}

async function submitDownload(url) {
    const safeUrl = normalizeHttpUrl(url);
    if (!safeUrl) {
        return { ok: false, error: "Некорректная ссылка." };
    }
    const token = await loadToken();
    if (!token) {
        return { ok: false, error: "Токен не задан — вставьте его в расширении." };
    }
    try {
        const response = await fetch(`${SERVER_URL}/api/downloads`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${token}`,
            },
            body: JSON.stringify({ url: safeUrl, timeLength: TIME_LENGTH_MINUTES }),
        });
        const text = await response.text();
        if (!response.ok) {
            if (response.status === 401) {
                return { ok: false, error: "Токен недействителен — скопируйте новый в профиле FileTransfer." };
            }
            return { ok: false, error: text || `Ошибка сервера (${response.status})` };
        }
        let task = null;
        try {
            task = JSON.parse(text);
        } catch {
            /* ответ не JSON — не критично */
        }
        return { ok: true, task };
    } catch {
        return { ok: false, error: "Сервер FileTransfer недоступен." };
    }
}

function notifyTab(tabId, text, kind = "ok") {
    if (!tabId) return;
    try {
        chrome.tabs.sendMessage(tabId, { type: "ft:notify", text, kind }).catch(() => {});
    } catch {
        /* вкладка уже закрыта */
    }
}

async function clearCapture() {
    try {
        await chrome.storage.session.remove(CAPTURE_KEY);
    } catch {
        /* session storage недоступен */
    }
}

// Обработчик сообщений от content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    // Принимаем сообщения только от самого расширения
    if (!sender || sender.id !== chrome.runtime.id) return false;
    if (!message || typeof message.type !== "string") return false;

    if (message.type === "ft:arm-capture") {
        if (!sender.tab || !sender.tab.id) {
            sendResponse({ ok: false });
            return false;
        }
        const capture = {
            tabId: sender.tab.id,
            pageUrl: message.pageUrl || sender.tab.url || "",
            until: Date.now() + CAPTURE_TTL_MS,
        };
        chrome.storage.session
            .set({ [CAPTURE_KEY]: capture })
            .then(() => sendResponse({ ok: true }))
            .catch(() => sendResponse({ ok: false }));
        return true;
    }

    if (message.type === "ft:disarm-capture") {
        clearCapture().then(() => sendResponse({ ok: true }));
        return true;
    }

    if (message.type === "ft:submit") {
        submitDownload(message.url).then(async (result) => {
            if (result.ok) {
                await clearCapture();
            }
            sendResponse(result);
        });
        return true;
    }

    return false;
});

// Перехват загрузки, запущенной нажатием выбранной кнопки:
// отменяем локальное скачивание и отправляем URL в FileTransfer.
chrome.downloads.onCreated.addListener((item) => {
    handleDownloadCreated(item);
});

async function handleDownloadCreated(item) {
    let data;
    try {
        data = await chrome.storage.session.get(CAPTURE_KEY);
    } catch {
        return;
    }
    const capture = data && data[CAPTURE_KEY];
    if (!capture) return;
    if (Date.now() > capture.until) {
        await clearCapture();
        return;
    }

    // Перехватываем только загрузки из активной вкладки, где выбирали кнопку
    try {
        const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!tabs[0] || tabs[0].id !== capture.tabId) return;
    } catch {
        return;
    }

    const url = item.finalUrl || item.url || "";
    if (!/^https?:\/\//i.test(url)) {
        await clearCapture();
        notifyTab(capture.tabId, "Этот файл отдаётся браузером как blob/data — сервер не может его скачать.", "error");
        return;
    }

    try {
        await chrome.downloads.cancel(item.id);
    } catch {
        /* загрузка уже завершена или отменена */
    }
    try {
        await chrome.downloads.erase({ id: item.id });
    } catch {
        /* игнорируем */
    }

    const result = await submitDownload(url);
    if (result.ok) {
        notifyTab(capture.tabId, "Файл скачивается в FileTransfer — он появится в «Моих файлах».", "ok");
    } else {
        notifyTab(capture.tabId, result.error || "Не удалось отправить загрузку в FileTransfer.", "error");
    }
}
