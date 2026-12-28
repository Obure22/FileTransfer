'use client';

import { useEffect, useRef, useState } from "react";
import { useI18n } from "./LanguageProvider";

function GlobeIcon() {
    return (
        <svg
            className="lang-button-globe"
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18" />
            <path d="M12 3c2.7 2.5 4 5.5 4 9s-1.3 6.5-4 9c-2.7-2.5-4-5.5-4-9s1.3-6.5 4-9z" />
        </svg>
    );
}

// Кнопка выбора языка с выпадающим списком. Стоит в шапке на каждой странице.
export default function LanguageSwitcher() {
    const { language, setLanguage, languages, t } = useI18n();
    const [open, setOpen] = useState(false);
    const rootRef = useRef(null);
    const current = languages.find((item) => item.code === language) || languages[0];

    useEffect(() => {
        if (!open) return undefined;

        function handlePointerDown(event) {
            if (rootRef.current && !rootRef.current.contains(event.target)) {
                setOpen(false);
            }
        }

        function handleKeyDown(event) {
            if (event.key === "Escape") {
                setOpen(false);
                rootRef.current?.querySelector(".lang-button")?.focus();
            }
        }

        document.addEventListener("mousedown", handlePointerDown);
        document.addEventListener("touchstart", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handlePointerDown);
            document.removeEventListener("touchstart", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [open]);

    function choose(code) {
        setLanguage(code);
        setOpen(false);
    }

    return (
        <div className={`lang-switcher${open ? " lang-switcher-open" : ""}`} ref={rootRef}>
            <button
                type="button"
                className="lang-button"
                onClick={() => setOpen((value) => !value)}
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-label={t("lang.choose")}
                title={t("lang.choose")}
            >
                <GlobeIcon />
                <span className="lang-button-name">{current.nativeName}</span>
                <span className="lang-button-code">{current.code.toUpperCase()}</span>
                <svg
                    className="lang-button-chevron"
                    viewBox="0 0 24 24"
                    width="14"
                    height="14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    <path d="m6 9 6 6 6-6" />
                </svg>
            </button>
            {open && (
                <ul className="lang-menu" role="listbox" aria-label={t("lang.choose")}>
                    {languages.map((item) => (
                        <li key={item.code} role="presentation">
                            <button
                                type="button"
                                role="option"
                                aria-selected={item.code === language}
                                className={`lang-option${item.code === language ? " active" : ""}`}
                                onClick={() => choose(item.code)}
                            >
                                <span className="lang-option-name">{item.nativeName}</span>
                                <span className="lang-option-code">{item.code.toUpperCase()}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
