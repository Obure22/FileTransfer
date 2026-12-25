'use client';

import { useRef, useState } from "react";
import { API_URL } from "@/lib/api";
import { formatTraffic } from "@/lib/format";
import { useToast } from "@/app/Toast";

export default function FormUpload({ fetchWhenUploaded, subscription }) {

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
            showToast("Выберите файл", "error");
            return;
        }
        if (subscription && file.size > subscription.maxFileSizeBytes) {
            showToast(`Файл больше лимита тарифа «${subscription.planName}» (до ${formatTraffic(subscription.maxFileSizeBytes)})`, "error");
            return;
        }
        if (subscription && subscription.fileCount >= subscription.maxFiles) {
            showToast(`Достигнут лимит количества файлов на тарифе «${subscription.planName}» (${subscription.maxFiles})`, "error");
            return;
        }
        if (!timeLength || Number(timeLength) <= 0) {
            showToast("Укажите время жизни файла в минутах", "error");
            return;
        }
        if (password.trim() !== "" && password.length < 4) {
            showToast("Пароль должен быть не короче 4 символов", "error");
            return;
        }
        if (maxDownloads !== "") {
            const limit = Number(maxDownloads);
            if (!Number.isInteger(limit) || limit < 1) {
                showToast("Лимит скачиваний должен быть целым числом больше нуля", "error");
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
                showToast("Файл загружен");
                fetchWhenUploaded();
            } else {
                setProgress(0);
                showToast(xhr.responseText || "Ошибка загрузки", "error");
            }
        };

        xhr.onerror = () => {
            setUploading(false);
            setProgress(0);
            showToast("Сервер недоступен", "error");
        };

        setUploading(true);
        setProgress(0);
        xhr.send(formData);
    }

    return (
        <section className="panel">
            <div className="panel-head">
                <h2>Загрузить файл</h2>
                <p className="panel-hint">
                    Файл удалится автоматически по истечении срока хранения. По желанию задайте пароль
                    и лимит скачиваний по публичной ссылке — их можно изменить и позже на странице файла.
                </p>
                {subscription && (
                    <p className="upload-limits">
                        Тариф «{subscription.planName}»: файл до {formatTraffic(subscription.maxFileSizeBytes)},
                        файлов {subscription.fileCount} из {subscription.maxFiles}.
                    </p>
                )}
            </div>

            <form className="upload-form" onSubmit={handleUpload} noValidate>
                <div className="field">
                    <label htmlFor="upload-file">Файл</label>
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
                        <label htmlFor="upload-time">Срок хранения, минут</label>
                        <input
                            id="upload-time"
                            type="number"
                            min="1"
                            step="1"
                            placeholder="Минуты хранения"
                            value={timeLength}
                            onChange={(e) => setTimeLength(e.target.value)}
                            disabled={uploading}
                        />
                    </div>

                    <button type="submit" className="upload-submit" disabled={uploading}>
                        {uploading ? "Загрузка…" : "Загрузить"}
                    </button>
                </div>

                <div className="upload-form-row upload-form-row-protect">
                    <div className="field upload-protect-password">
                        <label htmlFor="upload-password">Пароль для скачивания по ссылке</label>
                        <div className="password-row">
                            <input
                                id="upload-password"
                                type={showPassword ? "text" : "password"}
                                autoComplete="new-password"
                                placeholder="Без пароля"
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
                                {showPassword ? "Скрыть" : "Показать"}
                            </button>
                        </div>
                    </div>

                    <div className="field upload-protect-limit">
                        <label htmlFor="upload-limit">Лимит скачиваний по ссылке</label>
                        <input
                            id="upload-limit"
                            type="number"
                            min="1"
                            step="1"
                            placeholder="Без ограничений"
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
