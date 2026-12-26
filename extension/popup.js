// Popup расширения FileTransfer: токен из профиля, его проверка и запуск выбора кнопки.
// Адрес API фиксирован — пользователь ничего не настраивает.

const SERVER_URL = "http://localhost:8080";

const $ = (id) => document.getElementById(id);
let tokenValid = false;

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

function setValid(valid) {
    tokenValid = valid;
    $("pick").disabled = !valid;
}

async function checkToken(token) {
    try {
        const response = await fetch(`${SERVER_URL}/api/extension/verify`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (response.ok) {
            setStatus("Токен валиден", "ok");
            setValid(true);
            return true;
        }
        if (response.status === 401) {
            setStatus("Токен недействителен", "error");
            setValid(false);
            return false;
        }
        setStatus("Сервер FileTransfer недоступен", "error");
        setValid(false);
        return false;
    } catch {
        setStatus("Сервер FileTransfer недоступен", "error");
        setValid(false);
        return false;
    }
}

async function validateToken() {
    const token = $("token").value.trim();
    if (!token) {
        await chrome.storage.local.remove("token");
        setStatus("Вставьте токен из профиля FileTransfer", "warn");
        setValid(false);
        return false;
    }
    setStatus("Проверка токена…");
    setValid(false);
    return checkToken(token);
}

async function handleSave() {
    const token = $("token").value.trim();
    await chrome.storage.local.set({ token });
    await validateToken();
}

async function handlePick() {
    if (!tokenValid) return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id || !/^https?:\/\//i.test(tab.url || "")) {
        setStatus("Откройте страницу сайта и повторите", "error");
        return;
    }
    try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
        await chrome.tabs.sendMessage(tab.id, { type: "ft:start-picker" });
        window.close();
    } catch {
        setStatus("Обновите страницу и повторите", "error");
    }
}

async function init() {
    const stored = await chrome.storage.local.get({ token: "" });
    $("token").value = String(stored.token || "").trim();
    $("save").addEventListener("click", handleSave);
    $("pick").addEventListener("click", handlePick);
    $("token").addEventListener("keydown", (event) => {
        if (event.key === "Enter") handleSave();
    });
    $("token").addEventListener("input", () => setValid(false));
    await validateToken();
}

init();
