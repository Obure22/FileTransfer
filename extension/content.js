// Content script расширения FileTransfer.
// Инжектируется по кнопке из popup (activeTab) и работает только на текущей странице:
//  - режим выбора кнопки: подсвечивает элементы, по клику запоминает выбранную кнопку;
//  - если у кнопки есть прямая http(s)-ссылка — перехватывает клик и отправляет URL в FileTransfer;
//  - если ссылка формируется скриптом сайта — разрешает странице запустить загрузку,
//    а service worker перехватывает её через chrome.downloads.onCreated.

(function () {
    if (window.__fileTransferExtensionLoaded) return;
    window.__fileTransferExtensionLoaded = true;

    const CLICKABLE =
        "a[href], button, [role='button'], input[type='submit'], input[type='button'], input[type='image'], summary";
    const COLORS = {
        surface: "#fbfaf7",
        ink: "#1a1a18",
        muted: "#6b685f",
        line: "#bdb8a9",
        accent: "#2a5468",
        danger: "#9b2f27",
    };
    const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
    const MONO = 'ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace';

    let ui = null;
    let pickerActive = false;
    let hovered = null;
    let hoveredPrev = null;
    let selectedEl = null;
    let toastTimer = null;

    function applyStyle(el, styles) {
        Object.assign(el.style, styles);
        return el;
    }

    function sendMessage(message) {
        try {
            const result = chrome.runtime.sendMessage(message);
            if (result && typeof result.catch === "function") {
                result.catch(() => {});
            }
            return result;
        } catch {
            return Promise.resolve(null);
        }
    }

    function createUi() {
        if (ui) return ui;
        const host = document.createElement("div");
        host.id = "filetransfer-extension-host";
        applyStyle(host, {
            position: "fixed",
            top: "0",
            left: "0",
            width: "0",
            height: "0",
            zIndex: "2147483647",
            pointerEvents: "none",
        });
        const root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;

        const banner = applyStyle(document.createElement("div"), {
            position: "fixed",
            top: "16px",
            left: "50%",
            transform: "translateX(-50%)",
            display: "none",
            alignItems: "center",
            gap: "12px",
            maxWidth: "min(560px, calc(100vw - 32px))",
            padding: "10px 14px",
            borderRadius: "6px",
            background: COLORS.surface,
            border: `1px solid ${COLORS.line}`,
            boxShadow: "0 6px 24px rgba(26, 26, 24, 0.16)",
            color: COLORS.ink,
            fontFamily: FONT,
            fontSize: "13px",
            lineHeight: "1.4",
            pointerEvents: "none",
        });
        const bannerText = document.createElement("span");
        bannerText.style.fontFamily = FONT;
        bannerText.style.fontSize = "13px";
        bannerText.textContent = "FileTransfer: нажмите на кнопку скачивания на странице";
        const bannerHint = applyStyle(document.createElement("span"), {
            color: COLORS.muted,
            fontFamily: MONO,
            fontSize: "10px",
            letterSpacing: "0.04em",
            textTransform: "uppercase",
            whiteSpace: "nowrap",
        });
        bannerHint.textContent = "Esc — отмена";
        banner.append(bannerText, bannerHint);

        const toast = applyStyle(document.createElement("div"), {
            position: "fixed",
            right: "20px",
            bottom: "20px",
            maxWidth: "min(360px, calc(100vw - 40px))",
            padding: "10px 14px",
            borderRadius: "4px",
            background: COLORS.ink,
            color: "#f7f5ef",
            fontFamily: FONT,
            fontSize: "13px",
            lineHeight: "1.4",
            boxShadow: "0 6px 20px rgba(26, 26, 24, 0.2)",
            display: "none",
            pointerEvents: "none",
        });

        const chip = applyStyle(document.createElement("div"), {
            position: "fixed",
            left: "20px",
            bottom: "20px",
            display: "none",
            alignItems: "center",
            gap: "8px",
            padding: "6px 8px 6px 10px",
            borderRadius: "999px",
            background: COLORS.surface,
            border: `1px solid ${COLORS.line}`,
            color: COLORS.muted,
            fontFamily: MONO,
            fontSize: "11px",
            boxShadow: "0 2px 10px rgba(26, 26, 24, 0.12)",
            pointerEvents: "auto",
        });
        const chipText = document.createElement("span");
        chipText.style.fontFamily = MONO;
        chipText.style.fontSize = "11px";
        chipText.textContent = "FileTransfer · кнопка выбрана";
        const chipClose = applyStyle(document.createElement("button"), {
            all: "unset",
            cursor: "pointer",
            padding: "0 4px",
            color: COLORS.muted,
            fontFamily: FONT,
            fontSize: "14px",
            lineHeight: "1",
        });
        chipClose.type = "button";
        chipClose.title = "Отключить перехват";
        chipClose.setAttribute("aria-label", "Отключить перехват");
        chipClose.textContent = "×";
        chipClose.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            disableSelection(true);
        });
        chip.append(chipText, chipClose);

        root.append(banner, toast, chip);
        document.documentElement.appendChild(host);
        ui = { host, root, banner, toast, chip };
        return ui;
    }

    function showToast(text, kind = "ok") {
        const { toast } = createUi();
        toast.textContent = text;
        toast.style.background = kind === "error" ? COLORS.danger : COLORS.ink;
        toast.style.display = "block";
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toast.style.display = "none";
        }, kind === "error" ? 6500 : 4500);
    }

    function clickableFrom(target) {
        if (!(target instanceof Element)) return null;
        if (target.closest("#filetransfer-extension-host")) return null;
        return target.closest(CLICKABLE) || target;
    }

    function restoreHover() {
        if (hovered && hoveredPrev) {
            hovered.style.outline = hoveredPrev.outline;
            hovered.style.outlineOffset = hoveredPrev.outlineOffset;
            hovered.style.cursor = hoveredPrev.cursor;
        }
        hovered = null;
        hoveredPrev = null;
    }

    function hoverEl(target) {
        const el = clickableFrom(target);
        if (!el || el === hovered) return;
        restoreHover();
        hovered = el;
        hoveredPrev = {
            outline: el.style.outline,
            outlineOffset: el.style.outlineOffset,
            cursor: el.style.cursor,
        };
        el.style.outline = "2px solid #2a5468";
        el.style.outlineOffset = "2px";
        el.style.cursor = "crosshair";
    }

    function stopPicker() {
        pickerActive = false;
        restoreHover();
        if (ui) {
            ui.banner.style.display = "none";
        }
    }

    function startPicker() {
        createUi();
        pickerActive = true;
        selectedEl = null;
        ui.chip.style.display = "none";
        ui.banner.style.display = "flex";
        sendMessage({ type: "ft:disarm-capture" });
    }

    function disableSelection(notify) {
        selectedEl = null;
        if (ui) ui.chip.style.display = "none";
        sendMessage({ type: "ft:disarm-capture" });
        if (notify) showToast("Перехват отключён — загрузки снова идут в браузер.", "ok");
    }

    function selectElement(el) {
        selectedEl = el;
        stopPicker();
        createUi();
        ui.chip.style.display = "flex";
        showToast("Кнопка выбрана. Нажмите её — файл скачает FileTransfer.", "ok");
        sendMessage({ type: "ft:arm-capture", pageUrl: location.href });
    }

    function resolveHttpUrl(raw) {
        if (!raw) return null;
        const value = String(raw).trim();
        if (!value || value.startsWith("#") || /^(javascript|mailto|tel|data|blob):/i.test(value)) return null;
        try {
            const url = new URL(value, location.href);
            return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
        } catch {
            return null;
        }
    }

    function findDirectUrl(el) {
        if (!el || !(el instanceof Element)) return null;

        // 1. Ссылка <a href="...">
        const anchor = el.closest("a[href]");
        if (anchor) {
            const url = resolveHttpUrl(anchor.getAttribute("href"));
            if (url) return url;
        }

        // 2. data-атрибуты с прямой ссылкой
        const attrs = ["data-url", "data-href", "data-download-url", "data-src", "data-file"];
        for (const attr of attrs) {
            const source = el.hasAttribute(attr) ? el : el.closest(`[${attr}]`);
            if (source) {
                const url = resolveHttpUrl(source.getAttribute(attr));
                if (url) return url;
            }
        }

        // 3. URL в inline-обработчике onclick
        const onclick = el.getAttribute("onclick") || (el.closest("[onclick]")?.getAttribute("onclick") || "");
        const match = onclick.match(/https?:\/\/[^\s'"<>)]+/i);
        if (match) {
            const url = resolveHttpUrl(match[0]);
            if (url) return url;
        }

        // 4. Кнопка отправки GET-формы (POST-формы сервер скачать не может — их перехватит downloads.onCreated)
        const button = el.closest("button, input[type='submit'], input[type='image']");
        const form = button && button.form ? button.form : el.closest("form");
        if (form && button && button.type !== "button") {
            const method = (button.getAttribute("formmethod") || form.getAttribute("method") || "get").toLowerCase();
            if (method === "get") {
                const action = button.getAttribute("formaction") || form.getAttribute("action") || location.href;
                try {
                    const url = new URL(action, location.href);
                    if (url.protocol === "http:" || url.protocol === "https:") {
                        const data = new FormData(form);
                        for (const [key, value] of data.entries()) {
                            if (typeof value === "string") url.searchParams.set(key, value);
                        }
                        return url.href;
                    }
                } catch {
                    /* некорректный action */
                }
            }
        }

        return null;
    }

    async function submitFromPage(url) {
        showToast("Отправляем файл в FileTransfer…", "ok");
        try {
            const result = await sendMessage({ type: "ft:submit", url, pageUrl: location.href });
            if (result && result.ok) {
                showToast("Файл скачивается в FileTransfer — он появится в «Моих файлах».", "ok");
            } else {
                showToast(
                    (result && result.error) || "Не удалось отправить загрузку в FileTransfer.",
                    "error"
                );
            }
        } catch {
            showToast("Не удалось связаться с расширением FileTransfer.", "error");
        }
    }

    function handleClick(event) {
        if (pickerActive) {
            if (event.target instanceof Element && event.target.closest("#filetransfer-extension-host")) return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            const el = clickableFrom(event.target);
            restoreHover();
            if (el) {
                selectElement(el);
            } else {
                stopPicker();
            }
            return;
        }

        if (!selectedEl || !(event.target instanceof Element)) return;
        if (event.target.closest("#filetransfer-extension-host")) return;
        if (event.target !== selectedEl && !selectedEl.contains(event.target)) return;

        const url = findDirectUrl(selectedEl);
        if (!url) {
            // Ссылка формируется скриптом страницы: даём клику пройти,
            // а загрузку перехватит service worker (chrome.downloads.onCreated).
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        submitFromPage(url);
    }

    document.addEventListener("mouseover", (event) => {
        if (pickerActive) hoverEl(event.target);
    }, true);

    document.addEventListener("mouseout", () => {
        if (pickerActive) restoreHover();
    }, true);

    document.addEventListener("keydown", (event) => {
        if (pickerActive && event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            stopPicker();
            showToast("Выбор отменён", "ok");
        }
    }, true);

    document.addEventListener("click", handleClick, true);

    window.addEventListener("pagehide", () => {
        if (selectedEl) {
            sendMessage({ type: "ft:disarm-capture" });
        }
    });

    chrome.runtime.onMessage.addListener((message) => {
        if (!message || typeof message.type !== "string") return;
        if (message.type === "ft:start-picker") {
            startPicker();
        } else if (message.type === "ft:notify") {
            showToast(message.text || "", message.kind || "ok");
        }
    });
})();
