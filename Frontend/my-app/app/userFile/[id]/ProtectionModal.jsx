'use client';

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useI18n } from "@/app/LanguageProvider";

// Модальное окно настройки защиты файла: пароль и лимит скачиваний по публичным ссылкам.
export default function ProtectionModal({ file, onClose, onSaved }) {
    const { t, localizeError } = useI18n();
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
            setError(t("common.passwordShortError"));
            return;
        }
        if (maxDownloads !== "") {
            const value = Number(maxDownloads);
            if (!Number.isInteger(value) || value < 1) {
                setError(t("common.limitInvalidError"));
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
                setError(localizeError(await response.text()) || t("protection.errorSaveFailed"));
                return;
            }
            onSaved(await response.json());
        } catch {
            setError(t("common.serverUnavailable"));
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
                    <h2 id="protection-modal-title">{t("protection.title")}</h2>
                    <p className="panel-hint">{t("protection.hint")}</p>

                    {error && <p className="form-error" role="alert">{error}</p>}

                    <div className="field">
                        <label htmlFor="protection-password">{t("common.linkPassword")}</label>
                        <div className="password-row">
                            <input
                                ref={passwordRef}
                                id="protection-password"
                                type={showPassword ? "text" : "password"}
                                autoComplete="new-password"
                                maxLength={128}
                                placeholder={
                                    file.hasPassword
                                        ? (removePassword ? t("protection.passwordWillBeRemoved") : t("protection.passwordKeep"))
                                        : t("common.noPassword")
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
                                {showPassword ? t("common.hide") : t("common.show")}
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
                                <span>{t("protection.removePassword")}</span>
                            </label>
                        )}
                    </div>

                    <div className="field">
                        <label htmlFor="protection-limit">{t("common.linkLimit")}</label>
                        <input
                            id="protection-limit"
                            type="number"
                            min="1"
                            step="1"
                            placeholder={t("common.noLimit")}
                            value={maxDownloads}
                            onChange={(e) => setMaxDownloads(e.target.value)}
                            disabled={saving}
                        />
                        <p className="form-hint">{t("protection.limitHint")}</p>
                    </div>

                    {file.downloadCount > 0 && (
                        <label className="checkbox-field">
                            <input
                                type="checkbox"
                                checked={resetCount}
                                onChange={(e) => setResetCount(e.target.checked)}
                                disabled={saving}
                            />
                            <span>{t("protection.resetCount", { count: file.downloadCount })}</span>
                        </label>
                    )}

                    <div className="modal-buttons">
                        <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
                            {t("common.cancel")}
                        </button>
                        <button type="submit" disabled={saving}>
                            {saving ? t("common.saving") : t("common.save")}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
