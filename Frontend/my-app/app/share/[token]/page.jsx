'use client';

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { API_URL } from "@/lib/api";
import { useI18n } from "@/app/LanguageProvider";

// Публичная страница скачивания по ссылке. Авторизация не нужна.
// Если файл защищён паролем — сначала запрашиваем информацию о ссылке и показываем поле пароля.
export default function SharePage() {
    const { token } = useParams();
    const { t, formatDate, formatSize, localizeError } = useI18n();
    const [info, setInfo] = useState(null);
    const [loadingInfo, setLoadingInfo] = useState(true);
    const [error, setError] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [notice, setNotice] = useState("");

    const loadInfo = useCallback(async () => {
        try {
            const response = await fetch(`${API_URL}/api/share/${token}/info`);
            if (!response.ok) {
                setInfo(null);
                setError(localizeError(await response.text()) || t("share.errorNotFound"));
                return false;
            }
            setInfo(await response.json());
            return true;
        } catch {
            setError(t("common.serverUnavailable"));
            return false;
        } finally {
            setLoadingInfo(false);
        }
    }, [token, t, localizeError]);

    useEffect(() => {
        setLoadingInfo(true);
        loadInfo();
    }, [loadInfo]);

    const limitReached = info != null && info.remainingDownloads !== null && info.remainingDownloads <= 0;

    async function handleDownload(e) {
        e.preventDefault();
        if (loading || limitReached) return;
        if (info?.requiresPassword && password === "") {
            setError(t("share.errorEnterPassword"));
            return;
        }
        setError("");
        setNotice("");
        setLoading(true);
        try {
            const response = await fetch(`${API_URL}/api/share/${token}/download`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password: info?.requiresPassword ? password : "" }),
            });
            if (!response.ok) {
                setError(localizeError(await response.text()) || t("common.downloadFailed"));
                return;
            }
            const throttled = response.headers.get("X-Download-Throttled") === "1";
            const disposition = response.headers.get("Content-Disposition") || "";
            const star = disposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
            const plain = disposition.match(/filename\s*=\s*"([^"]+)"/i);
            let filename = info?.filename || "file";
            if (star) {
                try { filename = decodeURIComponent(star[1].trim()); } catch { filename = star[1].trim(); }
            } else if (plain) {
                filename = plain[1].trim();
            }
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            setNotice(throttled ? t("share.noticeThrottled") : t("share.noticeDownloaded"));
            setPassword("");
            // Обновляем информацию: остаток скачиваний мог измениться
            await loadInfo();
        } catch {
            setError(t("common.serverUnavailable"));
        } finally {
            setLoading(false);
        }
    }

    if (loadingInfo) {
        return (
            <main>
                <p className="empty-state">{t("common.loading")}</p>
            </main>
        );
    }

    if (!info) {
        return (
            <main>
                <h1>{t("share.heading")}</h1>
                <p className="form-error" role="alert" style={{ marginTop: 16 }}>
                    {error || t("share.errorNotFound")}
                </p>
            </main>
        );
    }

    return (
        <main>
            <div className="page-head">
                <h1 className="file-title">{info.filename}</h1>
                <p className="page-subtitle">{t("share.subtitle")}</p>
            </div>

            <dl className="profile-list">
                <div className="profile-row">
                    <dt>{t("share.size")}</dt>
                    <dd>{formatSize(info.size)}</dd>
                </div>
                <div className="profile-row">
                    <dt>{t("share.expires")}</dt>
                    <dd>{formatDate(info.expiresAt)}</dd>
                </div>
                {info.maxDownloads != null && (
                    <div className="profile-row">
                        <dt>{t("share.downloads")}</dt>
                        <dd>
                            {limitReached
                                ? t("share.limitReachedDetail", { count: info.downloadCount, max: info.maxDownloads })
                                : t("share.remainingDetail", { remaining: info.remainingDownloads, max: info.maxDownloads })}
                        </dd>
                    </div>
                )}
            </dl>

            {limitReached ? (
                <p className="form-error" role="alert" style={{ marginTop: 20 }}>
                    {t("share.limitReachedError")}
                </p>
            ) : (
                <form className="share-download-form" onSubmit={handleDownload} noValidate>
                    {info.requiresPassword && (
                        <div className="field">
                            <label htmlFor="share-password">{t("share.passwordLabel")}</label>
                            <div className="password-row">
                                <input
                                    id="share-password"
                                    type={showPassword ? "text" : "password"}
                                    autoComplete="off"
                                    placeholder={t("share.passwordPlaceholder")}
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    disabled={loading}
                                />
                                <button
                                    type="button"
                                    className="btn-secondary btn-sm"
                                    onClick={() => setShowPassword((value) => !value)}
                                    disabled={loading}
                                >
                                    {showPassword ? t("common.hide") : t("common.show")}
                                </button>
                            </div>
                        </div>
                    )}
                    {error && <p className="form-error" role="alert">{error}</p>}
                    {notice && <p className="form-success" role="status">{notice}</p>}
                    <div>
                        <button type="submit" disabled={loading}>
                            {loading ? t("share.downloading") : t("common.download")}
                        </button>
                    </div>
                </form>
            )}
        </main>
    );
}
