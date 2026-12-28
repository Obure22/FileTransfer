'use client';

import { useEffect, useRef, useState } from "react";
import { useI18n } from "./LanguageProvider";

// Модальное окно с полем ввода — замена window.prompt.
// Использование:
//   const [prompt, setPrompt] = useState(null);
//   <Prompt question="Новое имя файла:" initial={file.filename}
//           onOk={(value) => ...} onCancel={() => setPrompt(null)} />
// Показ: setPrompt({ question, initial, onOk: (value) => ... })
export default function Prompt({ question, initial = "", onOk, onCancel }) {
    const { t } = useI18n();
    const [value, setValue] = useState(initial);
    const inputRef = useRef(null);

    useEffect(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
    }, []);

    function submit(e) {
        e.preventDefault();
        onOk(value);
    }

    return (
        <div className="modal-overlay" onClick={onCancel}>
            <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                <form onSubmit={submit}>
                    <h2>{question}</h2>
                    <input
                        ref={inputRef}
                        type="text"
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                    />
                    <div className="modal-buttons">
                        <button type="button" className="btn-secondary" onClick={onCancel}>
                            {t("common.cancel")}
                        </button>
                        <button type="submit">{t("common.ok")}</button>
                    </div>
                </form>
            </div>
        </div>
    );
}
