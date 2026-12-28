import { cookies, headers } from "next/headers";
import {
    COOKIE_NAME,
    DEFAULT_LANGUAGE,
    detectLanguageFromAcceptLanguage,
    normalizeLanguage,
} from "./core";

// Язык для серверного рендера: сначала сохранённый выбор (cookie),
// затем язык из Accept-Language, иначе исходный русский.
export async function getServerLanguage() {
    const cookieStore = await cookies();
    const fromCookie = normalizeLanguage(cookieStore.get(COOKIE_NAME)?.value);
    if (fromCookie) return fromCookie;

    const headerStore = await headers();
    return detectLanguageFromAcceptLanguage(headerStore.get("accept-language")) || DEFAULT_LANGUAGE;
}
