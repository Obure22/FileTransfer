'use client';

import { useRef, useState } from "react";
import { API_URL } from "@/lib/api";
import { useToast } from "@/app/Toast";

export default function FormUpload({ fetchWhenUploaded }) {

    const [file, setFile] = useState(null);
    const [timeLength, setTimeLength] = useState("");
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
        if (!timeLength || Number(timeLength) <= 0) {
            showToast("Укажите время жизни файла в минутах", "error");
            return;
        }

        const formData = new FormData();
        formData.append("file", file);
        formData.append("timeLength", timeLength);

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
                <p className="panel-hint">Файл будет доступен вам и удалится автоматически по истечении срока хранения.</p>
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
