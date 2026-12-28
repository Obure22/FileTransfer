'use client';

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import {
    COOKIE_NAME,
    DEFAULT_LANGUAGE,
    LANGUAGES,
    STORAGE_KEY,
    detectLanguageFromNavigator,
    localeFor,
    normalizeLanguage,
    translate,
} from "@/lib/i18n/core";
import { localizeServerMessage } from "@/lib/i18n/serverMessages";
import {
    formatDate as formatDateRaw,
    formatSize as formatSizeRaw,
    formatTraffic as formatTrafficRaw,
} from "@/lib/format";

const LanguageContext = createContext(null);

function readStoredLanguage() {
    try {
        const saved = normalizeLanguage(window.localStorage.getItem(STORAGE_KEY));
        if (saved) return saved;
    } catch {
        // localStorage может быть недоступен
    }
    try {
        const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`));
        if (match) {
            const saved = normalizeLanguage(decodeURIComponent(match[1]));
            if (saved) return saved;
        }
    } catch {
        // cookie может быть недоступен
    }
    return null;
}

function saveLanguage(code) {
    try {
        window.localStorage.setItem(STORAGE_KEY, code);
    } catch {
        // localStorage может быть недоступен
    }
    try {
        // Cookie читает сервер, чтобы metadata и первый рендер сразу были на выбранном языке
        document.cookie = `${COOKIE_NAME}=${code}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {
        // cookie может быть недоступен
    }
}

// Внешний источник «язык, определённый на клиенте»: сохранённый выбор или локаль браузера.
// getServerSnapshot возвращает пустое значение, поэтому гидратация совпадает с сервером,
// а определение языка на клиенте не требует setState внутри эффекта.
let clientDetectedLanguage;
function subscribeLanguage() {
    return () => {};
}
function getClientLanguageSnapshot() {
    if (clientDetectedLanguage === undefined) {
        clientDetectedLanguage = readStoredLanguage() || detectLanguageFromNavigator() || "";
    }
    return clientDetectedLanguage;
}
function getServerLanguageSnapshot() {
    return "";
}

export function LanguageProvider({ initialLanguage = DEFAULT_LANGUAGE, children }) {
    const router = useRouter();
    const serverLanguage = normalizeLanguage(initialLanguage) || DEFAULT_LANGUAGE;
    const detectedLanguage = normalizeLanguage(
        useSyncExternalStore(subscribeLanguage, getClientLanguageSnapshot, getServerLanguageSnapshot)
    );
    const [selectedLanguage, setSelectedLanguage] = useState(null);
    const language = selectedLanguage || detectedLanguage || serverLanguage;

    useEffect(() => {
        document.documentElement.lang = language;
    }, [language]);

    const setLanguage = useCallback((next) => {
        const code = normalizeLanguage(next) || DEFAULT_LANGUAGE;
        saveLanguage(code);
        clientDetectedLanguage = code;
        setSelectedLanguage(code);
        // Перерисовываем серверную часть с новой cookie: обновятся <title> и метаданные
        router.refresh();
    }, [router]);

    const value = useMemo(() => ({
        language,
        locale: localeFor(language),
        languages: LANGUAGES,
        setLanguage,
        t: (key, vars) => translate(language, key, vars),
        localizeError: (message) => localizeServerMessage(message, language),
        formatSize: (bytes) => formatSizeRaw(bytes, language),
        formatDate: (iso) => formatDateRaw(iso, language),
        formatTraffic: (bytes) => formatTrafficRaw(bytes, language),
    }), [language, setLanguage]);

    return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useI18n() {
    const context = useContext(LanguageContext);
    if (!context) {
        throw new Error("useI18n must be used within LanguageProvider");
    }
    return context;
}
