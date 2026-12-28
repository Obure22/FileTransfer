import ru from "./dictionaries/ru";
import en from "./dictionaries/en";
import de from "./dictionaries/de";
import fr from "./dictionaries/fr";
import es from "./dictionaries/es";
import pt from "./dictionaries/pt";
import zh from "./dictionaries/zh";
import ja from "./dictionaries/ja";

// Список языков интерфейса. Порядок задаёт порядок в меню выбора языка.
export const LANGUAGES = [
    { code: "ru", nativeName: "Русский", locale: "ru-RU" },
    { code: "en", nativeName: "English", locale: "en-US" },
    { code: "es", nativeName: "Español", locale: "es-ES" },
    { code: "de", nativeName: "Deutsch", locale: "de-DE" },
    { code: "fr", nativeName: "Français", locale: "fr-FR" },
    { code: "pt", nativeName: "Português", locale: "pt-BR" },
    { code: "zh", nativeName: "中文", locale: "zh-CN" },
    { code: "ja", nativeName: "日本語", locale: "ja-JP" },
];

export const DEFAULT_LANGUAGE = "ru";
export const COOKIE_NAME = "ft_lang";
export const STORAGE_KEY = "ft_lang";

const DICTIONARIES = { ru, en, de, fr, es, pt, zh, ja };
const LANGUAGE_CODES = new Set(LANGUAGES.map((item) => item.code));
const LOCALE_BY_CODE = Object.fromEntries(LANGUAGES.map((item) => [item.code, item.locale]));

// «pt-BR» → «pt», «zh_CN» → «zh», «en» → «en»; неподдерживаемые языки → null.
export function normalizeLanguage(value) {
    if (!value) return null;
    const tag = String(value).trim().toLowerCase().replace(/_/g, "-");
    if (!tag) return null;
    if (LANGUAGE_CODES.has(tag)) return tag;
    const base = tag.split("-")[0];
    return LANGUAGE_CODES.has(base) ? base : null;
}

export function localeFor(language) {
    return LOCALE_BY_CODE[normalizeLanguage(language) || DEFAULT_LANGUAGE] || "ru-RU";
}

// Перевод по ключу с подстановкой {name}. Если ключа нет в выбранном языке,
// берём русский вариант; если нет и там — возвращаем сам ключ.
export function translate(language, key, vars) {
    const code = normalizeLanguage(language) || DEFAULT_LANGUAGE;
    const dictionary = DICTIONARIES[code] || DICTIONARIES[DEFAULT_LANGUAGE];
    let template = dictionary[key];
    if (template === undefined) template = DICTIONARIES[DEFAULT_LANGUAGE][key];
    if (template === undefined) return key;
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (match, name) => {
        const value = vars[name];
        return value === undefined || value === null ? match : String(value);
    });
}

// Разбор заголовка Accept-Language с учётом q-весов.
export function detectLanguageFromAcceptLanguage(header) {
    if (!header) return null;
    const entries = String(header)
        .split(",")
        .map((part, index) => {
            const [rawTag, ...params] = part.trim().split(";");
            let quality = 1;
            for (const param of params) {
                const [name, value] = param.trim().split("=");
                if (name === "q") {
                    const parsed = Number.parseFloat(value);
                    quality = Number.isFinite(parsed) ? parsed : 0;
                }
            }
            return { tag: rawTag.trim(), quality, index };
        })
        .filter((entry) => entry.tag && entry.quality > 0)
        .sort((a, b) => b.quality - a.quality || a.index - b.index);

    for (const entry of entries) {
        const code = normalizeLanguage(entry.tag);
        if (code) return code;
    }
    return null;
}

// Язык браузера: navigator.languages в порядке предпочтения, затем navigator.language.
export function detectLanguageFromNavigator() {
    if (typeof navigator === "undefined") return null;
    const candidates = [];
    if (Array.isArray(navigator.languages)) candidates.push(...navigator.languages);
    if (navigator.language) candidates.push(navigator.language);
    for (const candidate of candidates) {
        const code = normalizeLanguage(candidate);
        if (code) return code;
    }
    return null;
}
