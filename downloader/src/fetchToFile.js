import http from "node:http";
import https from "node:https";
import net from "node:net";
import fs from "node:fs";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DownloadError, validateUrlSyntax, resolvePublicHost, stripIpv6Brackets } from "./ssrf.js";

const USER_AGENT = "FileTransferDownloader/1.0 (+https://github.com/Obure22/FileTransfer)";

const MIME_EXTENSIONS = {
    "text/html": ".html",
    "application/xhtml+xml": ".html",
    "text/plain": ".txt",
    "text/csv": ".csv",
    "application/json": ".json",
    "application/pdf": ".pdf",
    "application/zip": ".zip",
    "application/x-zip-compressed": ".zip",
    "application/x-tar": ".tar",
    "application/gzip": ".gz",
    "application/x-gzip": ".gz",
    "application/x-7z-compressed": ".7z",
    "application/x-rar-compressed": ".rar",
    "application/vnd.rar": ".rar",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/svg+xml": ".svg",
    "image/bmp": ".bmp",
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "audio/mpeg": ".mp3",
    "audio/ogg": ".ogg",
    "application/msword": ".doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "application/vnd.ms-excel": ".xls",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
    "application/vnd.ms-powerpoint": ".ppt",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
    "application/epub+zip": ".epub",
    "application/x-iso9660-image": ".iso",
    "application/octet-stream": ".bin",
    "binary/octet-stream": ".bin",
};

export function formatLimit(bytes) {
    if (bytes >= 1024 * 1024 * 1024) {
        const gb = bytes / (1024 * 1024 * 1024);
        return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} ГБ`;
    }
    if (bytes >= 1024 * 1024) {
        return `${Math.round(bytes / (1024 * 1024))} МБ`;
    }
    return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

// Безопасное имя файла: без путей, управляющих символов и запрещённых в Windows символов.
export function sanitizeFilename(raw, contentType) {
    let name = typeof raw === "string" ? raw : "";
    name = name.split(/[\\/]/).pop() || "";
    name = name
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .replace(/[<>:"|?*]/g, "_")
        .trim()
        .replace(/^\.+/, "")
        .replace(/[. ]+$/g, "");
    if (!name) name = "download";

    const dot = name.lastIndexOf(".");
    const hasExtension = dot > 0 && dot < name.length - 1;
    const type = String(contentType || "").split(";")[0].trim().toLowerCase();
    if (!hasExtension && MIME_EXTENSIONS[type]) {
        name += MIME_EXTENSIONS[type];
    }

    if (name.length > 180) {
        const d = name.lastIndexOf(".");
        if (d > 0 && name.length - d <= 16) {
            name = name.slice(0, 180 - (name.length - d)) + name.slice(d);
        } else {
            name = name.slice(0, 180);
        }
    }
    return name;
}

// Типичные имена-«заглушки» в URL (эндпоинты скачивания), которые не являются именем файла.
const GENERIC_FILENAME_STEMS = new Set([
    "download", "downloads", "downloadfile", "download-file", "dl", "down",
    "__down", "get", "getfile", "get-file", "fetch", "file", "files",
    "attachment", "attach", "view", "open", "save", "stream", "redirect",
    "link", "index", "default", "export",
]);

// Расширения серверных скриптов: это не расширение скачиваемого файла.
const SCRIPT_EXTENSIONS = new Set([
    "php", "php3", "php5", "phtml", "asp", "aspx", "jsp", "jspx",
    "cgi", "pl", "py", "rb", "do", "action", "ashx", "axd", "svc",
]);

const QUERY_FILENAME_KEYS = [
    "filename", "file_name", "name", "fn", "file", "download", "attachment",
];

function decodePercent(value) {
    if (!/%[0-9a-fA-F]{2}/.test(value)) return value;
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

function splitExtension(name) {
    const dot = name.lastIndexOf(".");
    if (dot > 0 && dot < name.length - 1) {
        return { stem: name.slice(0, dot), ext: name.slice(dot + 1).toLowerCase() };
    }
    return { stem: name, ext: "" };
}

// Случайные и служебные имена: UUID, длинные хеши, числовые ID, токены CDN.
function isGeneratedName(stem) {
    const value = String(stem || "").trim();
    if (!value) return true;
    const firstDot = value.indexOf(".");
    if (firstDot > 0 && isGeneratedName(value.slice(0, firstDot))) return true;
    if (GENERIC_FILENAME_STEMS.has(value.toLowerCase())) return true;
    if (/^\d+$/.test(value)) return true;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) return true;
    if (/^[0-9a-f]{16,}$/i.test(value)) return true;
    if (value.length >= 24 && /^[A-Za-z0-9_-]+$/.test(value) && (value.match(/\d/g) || []).length >= 4) {
        return true;
    }
    return false;
}

// Разбирает Content-Disposition, в том числе filename*=UTF-8''...
function parseContentDisposition(disposition) {
    if (typeof disposition !== "string" || !disposition) return null;
    let name = null;
    const star = /filename\*\s*=\s*([^;]+)/i.exec(disposition);
    if (star) {
        let value = star[1].trim().replace(/^"|"$/g, "");
        const parts = /^[^']*'[^']*'(.*)$/.exec(value);
        if (parts) value = parts[1];
        name = decodePercent(value);
    }
    if (!name) {
        const quoted = /filename\s*=\s*="((?:\\.|[^"\\])*)"/i.exec(disposition);
        const plain = quoted || /filename\s*=\s*([^;]+)/i.exec(disposition);
        if (plain) {
            name = plain[1].trim().replace(/^"|"$/g, "").replace(/\\(.)/g, "$1");
        }
    }
    if (name) name = decodePercent(name);
    return name && name.trim() ? name.trim() : null;
}

// Приводит значение из query-параметра, имени из заголовка или сегмента URL к имени файла.
// Возвращает null для служебных и бессмысленных значений (download, __down, UUID, 12345).
function meaningfulName(raw) {
    if (typeof raw !== "string") return null;
    let value = raw.trim().replace(/^["']|["']$/g, "");
    if (!value || /^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return null;
    value = decodePercent(value);
    value = value.split(/[\\/]/).filter(Boolean).pop() || "";
    value = value.replace(/[\u0000-\u001f\u007f]/g, "").trim();
    if (!value) return null;

    const { stem, ext } = splitExtension(value);
    if (ext && SCRIPT_EXTENSIONS.has(ext)) {
        return isGeneratedName(stem) ? null : stem;
    }
    if (!ext) {
        return isGeneratedName(value) ? null : value;
    }
    return isGeneratedName(stem) ? null : value;
}

function filenameFromQuery(url) {
    const params = url.searchParams;
    if (!params || !params.toString()) return null;

    const disposition = params.get("response-content-disposition");
    if (disposition) {
        const fromDisposition = parseContentDisposition(disposition);
        if (fromDisposition) return fromDisposition;
    }

    for (const [key, value] of params) {
        if (!QUERY_FILENAME_KEYS.includes(key.toLowerCase())) continue;
        const cleaned = meaningfulName(value);
        if (cleaned) return cleaned;
    }
    return null;
}

// Понятное имя, если сервер не дал имени файла: домен вместо служебного сегмента URL.
function hostFallbackName(url) {
    const host = String(url.hostname || "")
        .replace(/^www\./i, "")
        .replace(/[^A-Za-z0-9.-]/g, "_")
        .replace(/^[._-]+|[._-]+$/g, "");
    return host || "download";
}

export function filenameFromResponse(url, headers) {
    let name = parseContentDisposition(headers["content-disposition"]);
    if (name) name = meaningfulName(name);
    if (!name) name = filenameFromQuery(url);
    if (!name) {
        const segment = String(url.pathname || "").split("/").filter(Boolean).pop();
        if (segment) name = meaningfulName(segment);
    }
    if (!name) {
        const host = hostFallbackName(url);
        const type = String(headers["content-type"] || "").split(";")[0].trim().toLowerCase();
        const ext = MIME_EXTENSIONS[type];
        name = ext ? `${host}${ext}` : host;
    }
    return sanitizeFilename(name, headers["content-type"]);
}

function friendlyNetworkError(err, host) {
    if (err instanceof DownloadError) return err;
    const code = err?.code;
    if (code === "ENOTFOUND") return new DownloadError(`Не удалось найти домен ${host}`);
    if (code === "ECONNREFUSED") return new DownloadError("Сервер отклонил подключение");
    if (code === "ECONNRESET" || code === "EPIPE") return new DownloadError("Соединение прервано сервером");
    if (code === "ETIMEDOUT" || code === "ESOCKETTIMEDOUT") return new DownloadError("Сервер не отвечает (таймаут)");
    if (code === "EAI_AGAIN") return new DownloadError("Не удалось найти домен (ошибка DNS)");
    if (
        code === "CERT_HAS_EXPIRED" ||
        code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
        code === "SELF_SIGNED_CERT_IN_CHAIN" ||
        code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
        code === "ERR_TLS_CERT_ALTNAME_INVALID" ||
        code === "ERR_SSL_WRONG_VERSION_NUMBER" ||
        (typeof code === "string" && code.startsWith("ERR_TLS"))
    ) {
        return new DownloadError("Ошибка защищённого соединения (TLS-сертификат)");
    }
    return new DownloadError("Не удалось скачать файл по ссылке");
}

function requestOnce(targetUrl, pinned, { connectTimeoutMs, idleTimeoutMs, signal }, state) {
    return new Promise((resolve, reject) => {
        const isHttps = targetUrl.protocol === "https:";
        const host = stripIpv6Brackets(targetUrl.hostname);
        const hostIsIp = net.isIP(host) !== 0;
        const port = targetUrl.port ? Number(targetUrl.port) : isHttps ? 443 : 80;

        const options = {
            method: "GET",
            port,
            path: `${targetUrl.pathname}${targetUrl.search}`,
            headers: {
                "User-Agent": USER_AGENT,
                "Accept": "*/*",
                "Accept-Encoding": "identity",
                "Host": targetUrl.host,
            },
            signal,
        };

        if (pinned) {
            // Подключаемся к уже проверенному IP, а имя домена передаём для SNI и проверки сертификата.
            options.host = pinned.address;
            options.family = pinned.family;
            if (isHttps && !hostIsIp) options.servername = host;
        } else {
            options.host = host;
            if (isHttps && !hostIsIp) options.servername = host;
        }

        let req;
        try {
            req = (isHttps ? https : http).request(options, (res) => {
                clearTimeout(headerTimer);
                resolve(res);
            });
        } catch (err) {
            reject(err);
            return;
        }

        const headerTimer = setTimeout(() => {
            state.timeoutError = new DownloadError("Сервер не отвечает (таймаут)");
            req.destroy(state.timeoutError);
        }, connectTimeoutMs);

        req.setTimeout(idleTimeoutMs, () => {
            state.timeoutError = new DownloadError("Сервер слишком долго не отвечает");
            req.destroy(state.timeoutError);
        });

        req.on("error", (err) => {
            clearTimeout(headerTimer);
            reject(state.timeoutError || err);
        });
        req.end();
    });
}

/**
 * Скачивает URL в файл dest, следуя перенаправлениям и проверяя каждый хост на SSRF.
 * Бросает DownloadError с понятным пользователю текстом при любой ошибке.
 */
export async function downloadToFile({
    url,
    dest,
    maxBytes,
    maxRedirects = 10,
    connectTimeoutMs = 15000,
    idleTimeoutMs = 60000,
    allowPrivateHosts = false,
    signal,
    onProgress = () => {},
}) {
    let current = validateUrlSyntax(url);
    let redirects = 0;

    while (true) {
        if (signal?.aborted) throw new DownloadError("Загрузка отменена");
        const pinned = await resolvePublicHost(current, { allowPrivateHosts });
        const host = stripIpv6Brackets(current.hostname);
        const state = { timeoutError: null };

        let res;
        try {
            res = await requestOnce(
                current,
                pinned,
                { connectTimeoutMs, idleTimeoutMs, signal },
                state
            );
        } catch (err) {
            if (signal?.aborted) throw new DownloadError("Загрузка отменена");
            throw friendlyNetworkError(state.timeoutError || err, host);
        }

        const status = res.statusCode || 0;

        if (status >= 300 && status < 400 && res.headers.location) {
            res.on("error", () => {});
            res.resume();
            if (++redirects > maxRedirects) {
                throw new DownloadError("Слишком много перенаправлений");
            }
            let next;
            try {
                next = new URL(res.headers.location, current);
            } catch {
                throw new DownloadError("Некорректный адрес перенаправления");
            }
            current = validateUrlSyntax(next.toString());
            continue;
        }

        if (status < 200 || status >= 300) {
            res.on("error", () => {});
            res.resume();
            throw new DownloadError(`Сервер вернул ошибку HTTP ${status}`);
        }

        const lengthHeader = res.headers["content-length"];
        const declared =
            lengthHeader && /^\d+$/.test(String(lengthHeader)) ? Number(lengthHeader) : null;
        if (declared !== null && declared > maxBytes) {
            res.destroy();
            throw new DownloadError(`Файл больше допустимого размера (${formatLimit(maxBytes)})`);
        }

        const total = declared !== null && declared > 0 ? declared : null;
        const filename = filenameFromResponse(current, res.headers);

        let downloaded = 0;
        onProgress({ downloaded: 0, total });

        const counter = new Transform({
            transform(chunk, _encoding, callback) {
                downloaded += chunk.length;
                if (downloaded > maxBytes) {
                    callback(
                        new DownloadError(`Файл больше допустимого размера (${formatLimit(maxBytes)})`)
                    );
                    return;
                }
                onProgress({ downloaded, total });
                callback(null, chunk);
            },
        });

        try {
            await pipeline(res, counter, fs.createWriteStream(dest), { signal });
        } catch (err) {
            if (signal?.aborted) throw new DownloadError("Загрузка отменена");
            throw friendlyNetworkError(state.timeoutError || err, host);
        }

        if (downloaded === 0) {
            throw new DownloadError("По ссылке нет данных для скачивания (пустой файл)");
        }

        return {
            filename,
            size: downloaded,
            contentType: res.headers["content-type"] || null,
        };
    }
}
