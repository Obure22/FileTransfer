'use client';

import Link from "next/link";
import { useState } from "react";
import { apiFetch } from "@/lib/api";
import { useToast } from "@/app/Toast";
import Prompt from "@/app/Prompt";

export function formatSize(bytes) {
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " МБ";
    if (bytes >= 1024) return (bytes / 1024).toFixed(1) + " КБ";
    return bytes + " Б";
}

export function formatDate(iso) {
    if (!iso) return "";
    return new Date(iso).toLocaleString("ru-RU");
}

export default function FilesList({ files, onRefresh }) {
    const showToast = useToast();
    const [shareLink, setShareLink] = useState("");
    // Открытое модальное окно: { question, initial, onOk } либо null
    const [modal, setModal] = useState(null);

    async function handleDelete(fileId) {
        const response = await apiFetch(`/api/files/${fileId}`, { method: "DELETE" });
        if (response.ok) {
            showToast("Файл удалён");
            setShareLink("");
            onRefresh();
        } else {
            showToast(await response.text(), "error");
        }
    }

    function handleRename(fileId, currentName) {
        setModal({
            question: "Новое имя файла:",
            initial: currentName,
            onOk: async (newName) => {
                setModal(null);
                if (!newName || newName === currentName) return;
                const response = await apiFetch(
                    `/api/files/${fileId}?newName=${encodeURIComponent(newName)}`,
                    { method: "PATCH" }
                );
                if (response.ok) {
                    showToast("Файл переименован");
                    onRefresh();
                } else {
                    showToast(await response.text(), "error");
                }
            },
            onCancel: () => setModal(null),
        });
    }

    function handleShare(fileId) {
        setModal({
            question: "Срок действия ссылки, в минутах:",
            initial: "60",
            onOk: async (minutes) => {
                setModal(null);
                if (!minutes || Number(minutes) <= 0) return;
                const response = await apiFetch(
                    `/api/files/${fileId}/share?minutes=${encodeURIComponent(minutes)}`,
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

    function copyLink() {
        navigator.clipboard.writeText(shareLink)
            .then(() => showToast("Ссылка скопирована"))
            .catch(() => showToast("Не удалось скопировать ссылку", "error"));
    }

    async function handleDownload(fileId, fileName) {
        const response = await apiFetch(`/api/files/${fileId}`);
        if (!response.ok) {
            showToast(await response.text(), "error");
            return;
        }
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(url);
    }

    return (
        <div>
            {shareLink && (
                <div className="share-link">
                    <a href={shareLink}>{shareLink}</a>
                    <button type="button" className="btn-secondary" onClick={copyLink}>Копировать</button>
                </div>
            )}
            {files.length === 0 ? (
                <p className="empty-state">Файлов пока нет — загрузите первый.</p>
            ) : (
                <ul>
                    {files.map((file) => (
                        <li key={file.id} className="file-item">
                            <div className="file-info">
                                <h3><Link href={`/userFile/${file.id}`}>{file.filename}</Link></h3>
                                <p className="file-meta">
                                    {formatSize(file.size)} · удалится {formatDate(file.deleteAt)}
                                </p>
                            </div>
                            <div className="file-actions">
                                <button onClick={() => handleDownload(file.id, file.filename)}>Скачать</button>
                                <button className="btn-secondary" onClick={() => handleRename(file.id, file.filename)}>Изменить</button>
                                <button className="btn-secondary" onClick={() => handleShare(file.id)}>Поделиться</button>
                                <button className="btn-danger" onClick={() => handleDelete(file.id)}>Удалить</button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
            {modal && (
                <Prompt
                    question={modal.question}
                    initial={modal.initial}
                    onOk={modal.onOk}
                    onCancel={modal.onCancel}
                />
            )}
        </div>
    );
}
