'use client';

import { useRef, useState } from "react";
import { API_URL } from "@/lib/api";
import { useToast } from "@/app/Toast";
import { useI18n } from "@/app/LanguageProvider";

export default function FormUpload({ fetchWhenUploaded, subscription }) {
    const { t, formatTraffic, localizeError } = useI18n();
    const [file, setFile] = useState(null);
    const [timeLength, setTimeLength] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [maxDownloads, setMaxDownloads] = useState("");
    const [uploading, setUploading] = useState(false);
    const [progress, setProgress] = useState(0);
    const fileInputRef = useRef(null);
    const showToast = useToast();

    function handleUpload(e) {
        e?.preventDefault?.();
        if (uploading) return;
        if (!file) {
            showToast(t("upload.errorNoFile"), "error");
            return;
        }
        if (subscription && file.size > subscription.maxFileSizeBytes) {
            showToast(t("upload.errorFileTooLarge", {
                plan: subscription.planName,
                size: formatTraffic(subscription.maxFileSizeBytes),
            }), "error");
            return;
        }
        if (subscription && subscription.fileCount >= subscription.maxFiles) {
            showToast(t("upload.errorFileCount", {
                plan: subscription.planName,
                max: subscription.maxFiles,
            }), "error");
            return;
        }
        if (!timeLength || Number(timeLength) <= 0) {
            showToast(t("upload.errorTimeRequired"), "error");
            return;
        }
        if (password.trim() !== "" && password.length < 4) {
            showToast(t("common.passwordShortError"), "error");
            return;
        }
        if (maxDownloads !== "") {
            const limit = Number(maxDownloads);
            if (!Number.isInteger(limit) || limit < 1) {
                showToast(t("common.limitInvalidError"), "error");
                return;
            }
        }

        const formData = new FormData();
        formData.append("file", file);
        formData.append("timeLength", timeLength);
        if (password.trim() !== "") {
            formData.append("password", password);
        }
        if (maxDownloads !== "") {
            formData.append("maxDownloads", maxDownloads);
        }

        // XHR вместо fetch: fetch не сообщает прогресс отправки
        const xhr = new XMLHttpRequest();
        xhr.open("POST", `${API_URL}/api/upload`);
        xhr.withCredentials = true;

        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
                setProgress(Math.round((e.loaded / e.total) * 100));
            }
        };

        xhr.onload = () => {
            setUploading(false);
            if (xhr.status >= 200 && xhr.status < 300) {
                setFile(null);
                setTimeLength("");
                setPassword("");
                setShowPassword(false);
                setMaxDownloads("");
                setProgress(0);
                if (fileInputRef.current) fileInputRef.current.value = "";
                showToast(t("upload.toastUploaded"));
                fetchWhenUploaded();
            } else {
                setProgress(0);
                showToast(localizeError(xhr.responseText) || t("upload.toastFailed"), "error");
            }
        };

        xhr.onerror = () => {
            setUploading(false);
            setProgress(0);
            showToast(t("common.serverUnavailable"), "error");
        };

        setUploading(true);
        setProgress(0);
        xhr.send(formData);
    }

    return (
        <section className="panel">
            <div className="panel-head">
                <h2>{t("upload.heading")}</h2>
                <p className="panel-hint">{t("upload.hint")}</p>
                {subscription && (
                    <p className="upload-limits">
                        {t("upload.planInfo", {
                            plan: subscription.planName,
                            size: formatTraffic(subscription.maxFileSizeBytes),
                            count: subscription.fileCount,
                            max: subscription.maxFiles,
                        })}
                    </p>
                )}
            </div>

            <form className="upload-form" onSubmit={handleUpload} noValidate>
                <div className="field">
                    <label htmlFor="upload-file">{t("upload.fileLabel")}</label>
                    <input
                        id="upload-file"
                        type="file"
                        ref={fileInputRef}
                        onChange={(e) => setFile(e.target.files[0] || null)}
                        disabled={uploading}
                    />
                </div>

                <div className="upload-form-row">
                    <div className="field upload-time-field">
                        <label htmlFor="upload-time">{t("upload.timeLabel")}</label>
                        <input
                            id="upload-time"
                            type="number"
                            min="1"
                            step="1"
                            placeholder={t("upload.timePlaceholder")}
                            value={timeLength}
                            onChange={(e) => setTimeLength(e.target.value)}
                            disabled={uploading}
                        />
                    </div>

                    <button type="submit" className="upload-submit" disabled={uploading}>
                        {uploading ? t("upload.uploading") : t("upload.submit")}
                    </button>
                </div>

                <div className="upload-form-row upload-form-row-protect">
                    <div className="field upload-protect-password">
                        <label htmlFor="upload-password">{t("common.linkPassword")}</label>
                        <div className="password-row">
                            <input
                                id="upload-password"
                                type={showPassword ? "text" : "password"}
                                autoComplete="new-password"
                                placeholder={t("common.noPassword")}
                                maxLength={128}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                disabled={uploading}
                            />
                            <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => setShowPassword((value) => !value)}
                                disabled={uploading}
                            >
                                {showPassword ? t("common.hide") : t("common.show")}
                            </button>
                        </div>
                    </div>

                    <div className="field upload-protect-limit">
                        <label htmlFor="upload-limit">{t("common.linkLimit")}</label>
                        <input
                            id="upload-limit"
                            type="number"
                            min="1"
                            step="1"
                            placeholder={t("common.noLimit")}
                            value={maxDownloads}
                            onChange={(e) => setMaxDownloads(e.target.value)}
                            disabled={uploading}
                        />
                    </div>
                </div>

                {uploading && (
                    <div className="upload-progress">
                        <div className="progress">
                            <div className="progress-bar" style={{ width: `${progress}%` }} />
                        </div>
                        <p className="upload-progress-text">{progress}%</p>
                    </div>
                )}
            </form>
        </section>
    );
}
