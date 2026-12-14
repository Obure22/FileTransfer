import dns from "node:dns";
import net from "node:net";

export class DownloadError extends Error {
    constructor(message) {
        super(message);
        this.name = "DownloadError";
    }
}

const MAX_URL_LENGTH = 2048;

// Проверка ссылки до начала загрузки: только http/https, без логина/пароля в URL.
export function validateUrlSyntax(raw) {
    if (typeof raw !== "string") {
        throw new DownloadError("Некорректная ссылка");
    }
    const trimmed = raw.trim();
    if (!trimmed) {
        throw new DownloadError("Укажите ссылку для скачивания");
    }
    if (trimmed.length > MAX_URL_LENGTH) {
        throw new DownloadError("Ссылка слишком длинная");
    }
    let url;
    try {
        url = new URL(trimmed);
    } catch {
        throw new DownloadError("Некорректная ссылка");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new DownloadError("Поддерживаются только ссылки http:// и https://");
    }
    if (url.username || url.password) {
        throw new DownloadError("Ссылка не должна содержать логин и пароль");
    }
    if (!url.hostname) {
        throw new DownloadError("В ссылке не указан домен");
    }
    return url;
}

function isBlockedIPv4(ip) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
        return true;
    }
    const [a, b, c] = parts;
    if (a === 0) return true;                                  // 0.0.0.0/8
    if (a === 10) return true;                                 // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true;         // 100.64.0.0/10 (CGNAT)
    if (a === 127) return true;                                // loopback
    if (a === 169 && b === 254) return true;                   // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;          // 172.16.0.0/12
    if (a === 192 && b === 168) return true;                   // 192.168.0.0/16
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24, 192.0.2.0/24
    if (a === 192 && b === 88 && c === 99) return true;        // 192.88.99.0/24 (6to4 relay)
    if (a === 198 && (b === 18 || b === 19)) return true;      // 198.18.0.0/15 (benchmark)
    if (a === 198 && b === 51 && c === 100) return true;       // 198.51.100.0/24 (doc)
    if (a === 203 && b === 0 && c === 113) return true;        // 203.0.113.0/24 (doc)
    if (a >= 224) return true;                                 // multicast + reserved + broadcast
    return false;
}

// Разворачивает IPv6 в массив из 8 16-битных групп. Возвращает null, если адрес некорректен.
function parseIPv6(ip) {
    if (ip.includes("%")) return null; // zone id (fe80::1%eth0 и т.п.)
    let text = ip.toLowerCase();

    // Встроенный IPv4 в конце: ::ffff:127.0.0.1 или ::127.0.0.1
    const lastColon = text.lastIndexOf(":");
    if (lastColon === -1) return null;
    const tail = text.slice(lastColon + 1);
    if (tail.includes(".")) {
        if (net.isIP(tail) !== 4) return null;
        const octets = tail.split(".").map(Number);
        const hi = ((octets[0] << 8) | octets[1]).toString(16);
        const lo = ((octets[2] << 8) | octets[3]).toString(16);
        text = `${text.slice(0, lastColon + 1)}${hi}:${lo}`;
    }

    const halves = text.split("::");
    if (halves.length > 2) return null;
    const head = halves[0] ? halves[0].split(":") : [];
    const tailGroups = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
    if (halves.length === 1 && head.length !== 8) return null;
    if (halves.length === 2 && head.length + tailGroups.length >= 8) return null;

    const fill = halves.length === 2 ? 8 - head.length - tailGroups.length : 0;
    const groups = [...head, ...Array(fill).fill("0"), ...tailGroups];
    if (groups.length !== 8) return null;

    const parsed = [];
    for (const group of groups) {
        if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
        parsed.push(Number.parseInt(group, 16));
    }
    return parsed;
}

function isBlockedIPv6(ip) {
    const h = parseIPv6(ip);
    if (!h) return true;

    // Разрешаем только глобальный юникаст 2000::/3 — этого достаточно для публичного интернета.
    // Loopback (::1), ULA (fc00::/7), link-local (fe80::/10), multicast (ff00::/8),
    // IPv4-mapped (::ffff:0:0/96) и NAT64 (64:ff9b::/96) сюда не попадают и блокируются.
    if ((h[0] & 0xe000) !== 0x2000) return true;

    // Специальные диапазоны внутри 2000::/3.
    if (h[0] === 0x2001 && h[1] === 0x0db8) return true;                  // 2001:db8::/32 (документация)
    if (h[0] === 0x2001 && h[1] === 0x0000) return true;                  // 2001::/32 (Teredo)
    if (h[0] === 0x2001 && (h[1] & 0xfff0) === 0x0010) return true;       // 2001:10::/28 (ORCHID)
    if (h[0] === 0x2001 && (h[1] & 0xfff0) === 0x0020) return true;       // 2001:20::/28 (ORCHIDv2)
    if (h[0] === 0x2001 && h[1] === 0x0002) return true;                  // 2001:2::/48 (benchmark)
    if (h[0] === 0x2002) return true;                                     // 2002::/16 (6to4, встраивает IPv4)
    if (h[0] === 0x3fff && (h[1] & 0xf000) === 0x0000) return true;       // 3fff::/20 (документация)
    return false;
}

// true — адрес внутренний/служебный, скачивать по нему запрещено.
export function isBlockedIp(ip) {
    const text = String(ip || "").trim().replace(/^\[|\]$/g, "");
    const family = net.isIP(text);
    if (family === 4) return isBlockedIPv4(text);
    if (family === 6) return isBlockedIPv6(text);
    return true;
}

export function stripIpv6Brackets(hostname) {
    return String(hostname || "").replace(/^\[|\]$/g, "");
}

// Проверяет, куда ведёт хост, и возвращает конкретный публичный IP для подключения.
// Соединение идёт строго на проверенный IP (pinning), поэтому DNS-rebinding не проходит.
// Если allowPrivateHosts=true (только для тестов), возвращает null — подключение по имени.
export async function resolvePublicHost(url, { allowPrivateHosts = false } = {}) {
    const host = stripIpv6Brackets(url.hostname);
    const literalFamily = net.isIP(host);

    if (allowPrivateHosts) {
        if (literalFamily) {
            return { address: host, family: literalFamily };
        }
        return null;
    }

    if (literalFamily) {
        if (isBlockedIp(host)) {
            throw new DownloadError("Ссылка ведёт на внутренний или служебный адрес — загрузка запрещена");
        }
        return { address: host, family: literalFamily };
    }

    let addresses;
    try {
        addresses = await dns.promises.lookup(host, { all: true, verbatim: true });
    } catch {
        throw new DownloadError(`Не удалось найти домен ${host}`);
    }
    if (!addresses || addresses.length === 0) {
        throw new DownloadError(`Не удалось найти домен ${host}`);
    }

    // Если хотя бы один адрес домена внутренний — отклоняем весь запрос.
    for (const entry of addresses) {
        if (isBlockedIp(entry.address)) {
            throw new DownloadError("Домен указывает на внутренний или служебный адрес — загрузка запрещена");
        }
    }

    const preferred = addresses.find((entry) => entry.family === 4) || addresses[0];
    return { address: preferred.address, family: preferred.family };
}
