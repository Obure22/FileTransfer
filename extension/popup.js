// Popup расширения FileTransfer: настройки подключения, запуск выбора кнопки
// на странице и список активных загрузок (через API /api/downloads с Bearer-токеном).

const DEFAULTS = {
    serverUrl: "http://localhost:8080",
    siteUrl: "http://localhost:3000",
    token: "",
    timeLength: 60,
};

const $ = (id) => document.getElementById(id);
const ACTIVE_STATUSES = new Set(["QUEUED", "DOWNLOADING"]);
let pollTimer = null;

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

function fillForm(settings) {
    $("serverUrl").value = settings.serverUrl;
    $("siteUrl").value = settings.siteUrl;
    $("token").value = settings.token;
    $("timeLength").value = settings.timeLength;
    $("openFiles").href = `${settings.siteUrl}/userFiles`;
}

function setStatus(text, kind = "") {
    const box = $("status");
    box.textContent = "";
    const dot = document.createElement("span");
    dot.className = "status-dot";
    const label = document.createElement("span");
    label.textContent = text;
    box.append(dot, label);
    box.className = `status${kind ? ` status-${kind}` : ""}`;
}

function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value >= 1024 * 1024 * 1024) {
        return `${(Math.round((value / (1024 * 1024 * 1024)) * 10) / 10).toLocaleString("ru-RU")} ГБ`;
    }
    if (value >= 1024 * 1024) return `${Math.round(value / (1024 * 1024))} МБ`;
    if (value >= 1024) return `${Math.round(value / 1024)} КБ`;
    return `${value} Б`;
}

function taskStatusText(task) {
    if (task.status === "QUEUED") return "В очереди…";
    if (task.status === "DOWNLOADING") {
        if (task.totalBytes && task.totalBytes > 0) {
            const percent = Math.min(100, Math.round((task.downloadedBytes / task.totalBytes) * 100));
            return `Скачивается ${percent}%`;
        }
        return `Скачивается ${formatBytes(task.downloadedBytes)}`;
    }
    if (task.status === "ERROR") return task.error || "Ошибка загрузки";
    if (task.status === "CANCELLED") return "Отменено";
    return task.status || "";
}

async function apiRequest(settings, path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (settings.token) {
        headers.set("Authorization", `Bearer ${settings.token}`);
    }
    return fetch(`${settings.serverUrl}${path}`, { ...options, headers });
}

function schedulePoll(settings, active) {
    clearTimeout(pollTimer);
    if (!active) return;
    pollTimer = setTimeout(async () => {
        const fresh = await loadSettings();
        await refreshTasks(fresh);
    }, 1800);
}

function renderTasks(settings, tasks) {
    const box = $("tasks");
    const list = $("taskList");
    list.textContent = "";

    const visible = tasks.filter((task) => task.status !== "DONE").slice(0, 4);
    const hasActive = tasks.some((task) => ACTIVE_STATUSES.has(task.status));
    if (visible.length === 0) {
        box.hidden = true;
        schedulePoll(settings, hasActive);
        return;
    }

    box.hidden = false;
    for (const task of visible) {
        const item = document.createElement("li");
        item.className = "task";

        const top = document.createElement("div");
        top.className = "task-top";

        const title = document.createElement("span");
        title.className = "task-title";
        title.textContent = task.filename || task.url || `Задача #${task.id}`;
        title.title = task.url || "";
        top.appendChild(title);

        if (ACTIVE_STATUSES.has(task.status)) {
            const cancel = document.createElement("button");
            cancel.type = "button";
            cancel.className = "task-cancel";
            cancel.textContent = "Отменить";
            cancel.addEventListener("click", async () => {
                cancel.disabled = true;
                try {
                    await apiRequest(settings, `/api/downloads/${task.id}`, { method: "DELETE" });
                } catch {
                    /* повторим при следующем обновлении */
                }
                const fresh = await loadSettings();
                await refreshTasks(fresh);
            });
            top.appendChild(cancel);
        }

        const status = document.createElement("div");
        status.className = `task-status${task.status === "ERROR" ? " task-status-error" : ""}`;
        status.textContent = taskStatusText(task);

        item.append(top, status);
        list.appendChild(item);
    }
    schedulePoll(settings, hasActive);
}

async function refreshTasks(settings) {
    if (!settings.token) {
        setStatus("Токен не задан — скопируйте его в профиле FileTransfer.", "warn");
        $("pick").disabled = true;
        $("tasks").hidden = true;
        schedulePoll(settings, false);
        return;
    }
    try {
        const response = await apiRequest(settings, "/api/downloads");
        if (response.status === 401) {
            setStatus("Токен недействителен — скопируйте новый в профиле FileTransfer.", "error");
            $("pick").disabled = true;
            $("tasks").hidden = true;
            schedulePoll(settings, false);
            return;
        }
        if (!response.ok) {
            throw new Error(await response.text());
        }
        const tasks = await response.json();
        setStatus(`Подключено · ${settings.serverUrl}`, "ok");
        $("pick").disabled = false;
        renderTasks(settings, Array.isArray(tasks) ? tasks : []);
    } catch {
        setStatus("Сервер недоступен — проверьте адрес API в настройках.", "error");
        $("pick").disabled = true;
        $("tasks").hidden = true;
        schedulePoll(settings, false);
    }
}

async function handleSave() {
    const settings = {
        serverUrl: normalizeUrl($("serverUrl").value, DEFAULTS.serverUrl),
        siteUrl: normalizeUrl($("siteUrl").value, DEFAULTS.siteUrl),
        token: $("token").value.trim(),
        timeLength: Math.max(1, Math.floor(Number($("timeLength").value) || DEFAULTS.timeLength)),
    };
    await chrome.storage.local.set(settings);
    fillForm(settings);
    await refreshTasks(settings);
}

async function handlePick() {
    const settings = await loadSettings();
    if (!settings.token) {
        setStatus("Сначала вставьте токен из профиля FileTransfer и нажмите «Сохранить».", "error");
        $("token").focus();
        return;
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
        setStatus("Не удалось определить активную вкладку.", "error");
        return;
    }
    if (!/^https?:\/\//i.test(tab.url || "")) {
        setStatus("Откройте обычную страницу сайта (http:// или https://) и повторите.", "error");
        return;
    }
    try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
        await chrome.tabs.sendMessage(tab.id, { type: "ft:start-picker" });
        window.close();
    } catch {
        setStatus("Не удалось запустить выбор на этой странице — обновите её и повторите.", "error");
    }
}

async function init() {
    const settings = await loadSettings();
    fillForm(settings);
    $("save").addEventListener("click", handleSave);
    $("saveSettings").addEventListener("click", handleSave);
    $("pick").addEventListener("click", handlePick);
    await refreshTasks(settings);
}

init();
