'use client';

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";

// Модальное окно настройки защиты файла: пароль и лимит скачиваний по публичным ссылкам.
export default function ProtectionModal({ file, onClose, onSaved }) {
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [removePassword, setRemovePassword] = useState(false);
    const [maxDownloads, setMaxDownloads] = useState(file.maxDownloads != null ? String(file.maxDownloads) : "");
    const [resetCount, setResetCount] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const passwordRef = useRef(null);

    useEffect(() => {
        passwordRef.current?.focus();
    }, []);

    async function handleSubmit(e) {
        e.preventDefault();
        if (!removePassword && password.trim() !== "" && password.length < 4) {
            setError("Пароль должен быть не короче 4 символов");
            return;
        }
        if (maxDownloads !== "") {
            const value = Number(maxDownloads);
            if (!Number.isInteger(value) || value < 1) {
                setError("Лимит скачиваний должен быть целым числом больше нуля");
                return;
            }
        }
        setSaving(true);
        setError("");
        try {
            const response = await apiFetch(`/api/files/${file.id}/settings`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    password: removePassword ? "" : password,
                    removePassword,
                    maxDownloads: maxDownloads === "" ? null : Number(maxDownloads),
                    resetDownloadCount: resetCount,
                }),
            });
            if (!response.ok) {
                setError((await response.text()) || "Не удалось сохранить настройки");
                return;
            }
            onSaved(await response.json());
        } catch {
            setError("Сервер недоступен");
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="modal-overlay" onClick={() => !saving && onClose()}>
            <div
                className="modal modal-wide"
                role="dialog"
                aria-modal="true"
                aria-labelledby="protection-modal-title"
                onClick={(e) => e.stopPropagation()}
            >
                <form className="protection-form" onSubmit={handleSubmit} noValidate>
                    <h2 id="protection-modal-title">Защита файла</h2>
                    <p className="panel-hint">
                        Пароль и лимит действуют при скачивании по публичной ссылке.
                        Вы как владелец можете скачивать файл как обычно.
                    </p>

                    {error && <p className="form-error" role="alert">{error}</p>}

                    <div className="field">
                        <label htmlFor="protection-password">Пароль для скачивания по ссылке</label>
                        <div className="password-row">
                            <input
                                ref={passwordRef}
                                id="protection-password"
                                type={showPassword ? "text" : "password"}
                                autoComplete="new-password"
                                maxLength={128}
                                placeholder={
                                    file.hasPassword
                                        ? (removePassword ? "Пароль будет снят" : "Оставьте пустым, чтобы не менять")
                                        : "Без пароля"
                                }
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                disabled={saving || removePassword}
                            />
                            <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => setShowPassword((value) => !value)}
                                disabled={saving || removePassword}
                            >
                                {showPassword ? "Скрыть" : "Показать"}
                            </button>
                        </div>
                        {file.hasPassword && (
                            <label className="checkbox-field">
                                <input
                                    type="checkbox"
                                    checked={removePassword}
                                    onChange={(e) => setRemovePassword(e.target.checked)}
                                    disabled={saving}
                                />
                                <span>Снять пароль — файл можно будет скачивать по ссылке без пароля</span>
                            </label>
                        )}
                    </div>

                    <div className="field">
                        <label htmlFor="protection-limit">Лимит скачиваний по ссылке</label>
                        <input
                            id="protection-limit"
                            type="number"
                            min="1"
                            step="1"
                            placeholder="Без ограничений"
                            value={maxDownloads}
                            onChange={(e) => setMaxDownloads(e.target.value)}
                            disabled={saving}
                        />
                        <p className="form-hint">Оставьте поле пустым, чтобы не ограничивать число скачиваний.</p>
                    </div>

                    {file.downloadCount > 0 && (
                        <label className="checkbox-field">
                            <input
                                type="checkbox"
                                checked={resetCount}
                                onChange={(e) => setResetCount(e.target.checked)}
                                disabled={saving}
                            />
                            <span>Сбросить счётчик скачиваний (сейчас {file.downloadCount})</span>
                        </label>
                    )}

                    <div className="modal-buttons">
                        <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
                            Отмена
                        </button>
                        <button type="submit" disabled={saving}>
                            {saving ? "Сохранение…" : "Сохранить"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
