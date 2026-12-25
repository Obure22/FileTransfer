'use client';

import { useCallback, useEffect, useState } from "react";
import FilesList from "./FilesList.jsx";
import FormUpload from "./FormUpload.jsx";
import DownloadByLink from "./DownloadByLink.jsx";
import { apiFetch } from "@/lib/api";

export default function FileManager() {
    const [files, setFiles] = useState([]);
    const [subscription, setSubscription] = useState(null);
    const [loading, setLoading] = useState(true);

    const fetchFiles = useCallback(async () => {
        try {
            const response = await apiFetch(`/api/files/user`);
            if (response.ok) {
                setFiles(await response.json());
            }
        } catch {
            // сеть недоступна — оставляем текущий список
        } finally {
            setLoading(false);
        }
    }, []);

    const fetchSubscription = useCallback(async () => {
        try {
            const response = await apiFetch(`/api/subscription`);
            if (response.ok) {
                setSubscription(await response.json());
            }
        } catch {
            // лимиты не критичны для отображения списка
        }
    }, []);

    useEffect(() => {
        fetchFiles();
        fetchSubscription();
    }, [fetchFiles, fetchSubscription]);

    const refreshAll = useCallback(() => {
        fetchFiles();
        fetchSubscription();
    }, [fetchFiles, fetchSubscription]);

    return (
        <div className="files-manager">
            <div className="page-head">
                <h1>Мои файлы</h1>
                <p className="page-subtitle">
                    Загрузите файл, скачайте его по ссылке в фоне или поделитесь публичной ссылкой на готовый файл.
                </p>
            </div>

            <div className="panels-grid">
                <FormUpload fetchWhenUploaded={refreshAll} subscription={subscription} />
                <DownloadByLink onDownloaded={refreshAll} />
            </div>

            <section className="files-section">
                <div className="section-head">
                    <h2>Ваши файлы</h2>
                    {!loading && <span className="count-badge">{files.length}</span>}
                </div>
                {loading
                    ? <p className="empty-state">Загрузка…</p>
                    : <FilesList files={files} onRefresh={refreshAll} />
                }
            </section>
        </div>
    );
}
