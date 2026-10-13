'use client';

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { useToast } from "@/app/Toast";
import Prompt from "@/app/Prompt";

function formatSize(bytes) {
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " МБ";
    if (bytes >= 1024) return (bytes / 1024).toFixed(1) + " КБ";
    return bytes + " Б";
}

function formatDate(iso) {
    if (!iso) return "";
    return new Date(iso).toLocaleString("ru-RU");
}

export default function FilePage() {
    const { id } = useParams();
    const router = useRouter();
    const showToast = useToast();
    const [file, setFile] = useState(null);
    const [error, setError] = useState("");
    const [shareLink, setShareLink] = useState("");
    // Открытое модальное окно: { question, initial, onOk } либо null
    const [modal, setModal] = useState(null);

    useEffect(() => {
        async function load() {
            try {
                const res = await apiFetch(`/api/files/${id}/info`);
                if (res.ok) {
                    setFile(await res.json());
                } else {
                    setError(await res.text());
                }
            } catch (e) {
                setError(String(e));
            }
        }
        load();
    }, [id]);

    async function handleDownload() {
        const response = await apiFetch(`/api/files/${id}`);
        if (!response.ok) return;
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.filename;
        a.click();
        URL.revokeObjectURL(url);
    }

    function handleRename() {
        setModal({
            question: "Новое имя файла:",
            initial: file.filename,
            onOk: async (newName) => {
                setModal(null);
                if (!newName || newName === file.filename) return;
                const response = await apiFetch(
                    `/api/files/${id}?newName=${encodeURIComponent(newName)}`,
                    { method: "PATCH" }
                );
                if (response.ok) {
                    setFile({ ...file, filename: newName });
                    showToast("Файл переименован");
                } else {
                    showToast(await response.text(), "error");
                }
            },
            onCancel: () => setModal(null),
        });
    }

    function handleShare() {
        setModal({
            question: "Срок действия ссылки, в минутах:",
            initial: "60",
            onOk: async (minutes) => {
                setModal(null);
                if (!minutes || Number(minutes) <= 0) return;
                const response = await apiFetch(
                    `/api/files/${id}/share?minutes=${encodeURIComponent(minutes)}`,
                    { method: "POST" }
                );
                if (response.ok) {
                    const data = await response.json();
                    setShareLink(`${window.location.origin}/share/${data.token}`);
                    showToast("Ссылка создана");
                } else {
                    showToast(await response.text(), "error");
                }
            },
            onCancel: () => setModal(null),
        });
    }

    async function handleDelete() {
        const response = await apiFetch(`/api/files/${id}`, { method: "DELETE" });
        if (response.ok) {
            router.push("/userFiles");
        } else {
            showToast(await response.text(), "error");
        }
    }

    function copyLink() {
        navigator.clipboard.writeText(shareLink)
            .then(() => showToast("Ссылка скопирована"))
            .catch(() => showToast("Не удалось скопировать ссылку", "error"));
    }

    if (error && !file) return <main><p>Ошибка: {error}</p></main>;
    if (!file) return <main><p>Загрузка…</p></main>;

    return (
        <main>
            <div className="actions">
                <h1>{file.filename}</h1>
                <p>Размер: {formatSize(file.size)}</p>
                <p>Удалится: {formatDate(file.deleteAt)}</p>
                {shareLink && (
                    <div className="share-link">
                        <a href={shareLink}>{shareLink}</a>
                        <button type="button" className="btn-secondary" onClick={copyLink}>Копировать</button>
                    </div>
                )}
                <div className="file-actions">
                    <button onClick={handleDownload}>Скачать</button>
                    <button className="btn-secondary" onClick={handleRename}>Переименовать</button>
                    <button className="btn-secondary" onClick={handleShare}>Поделиться</button>
                    <button className="btn-danger" onClick={handleDelete}>Удалить</button>
                </div>
            </div>
            {modal && (
                <Prompt
                    question={modal.question}
                    initial={modal.initial}
                    onOk={modal.onOk}
                    onCancel={modal.onCancel}
                />
            )}
        </main>
    );
}
