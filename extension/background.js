// Service worker расширения FileTransfer.
// Принимает выбранную на странице кнопку, перехватывает запущенную ею загрузку
// (chrome.downloads.onCreated), отменяет её в браузере и отправляет URL на скачивание в FileTransfer.

const DEFAULTS = {
    serverUrl: "http://localhost:8080",
    siteUrl: "http://localhost:3000",
    token: "",
    timeLength: 60,
};

// Сколько действует выбор кнопки (мс), пока расширение перехватывает загрузки с вкладки
const CAPTURE_TTL_MS = 10 * 60 * 1000;
const CAPTURE_KEY = "ftCapture";

function normalizeUrl(value, fallback) {
    const raw = String(value || "").trim();
    if (!raw) return fallback;
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
    try {
        const parsed = new URL(withScheme);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return fallback;
        return withScheme.replace(/\/+$/, "");
    } catch {
        return fallback;
    }
}

async function loadSettings() {
    const stored = await chrome.storage.local.get(DEFAULTS);
    const timeLength = Number(stored.timeLength);
    return {
        serverUrl: normalizeUrl(stored.serverUrl, DEFAULTS.serverUrl),
        siteUrl: normalizeUrl(stored.siteUrl, DEFAULTS.siteUrl),
        token: String(stored.token || "").trim(),
        timeLength: Number.isFinite(timeLength) && timeLength >= 1 ? Math.floor(timeLength) : DEFAULTS.timeLength,
    };
}

async function submitDownload(url) {
    const settings = await loadSettings();
    if (!settings.token) {
        return { ok: false, error: "Токен не задан — откройте расширение и вставьте токен из профиля FileTransfer." };
    }
    try {
        const response = await fetch(`${settings.serverUrl}/api/downloads`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${settings.token}`,
            },
            body: JSON.stringify({ url, timeLength: settings.timeLength }),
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
        return { ok: false, error: "Сервер FileTransfer недоступен — проверьте адрес API в настройках расширения." };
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

// Обработчик сообщений от popup и content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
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
