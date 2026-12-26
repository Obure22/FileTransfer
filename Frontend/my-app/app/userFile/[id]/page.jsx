'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { compressionPercent, formatDate, formatSize } from "@/lib/format";
import { useToast } from "@/app/Toast";
import Prompt from "@/app/Prompt";
import ProtectionModal from "./ProtectionModal.jsx";

export default function FilePage() {
    const { id } = useParams();
    const router = useRouter();
    const showToast = useToast();
    const [file, setFile] = useState(null);
    const [error, setError] = useState("");
    const [shareLink, setShareLink] = useState("");
    // Открытое модальное окно: { question, initial, onOk } либо null
    const [modal, setModal] = useState(null);
    const [settingsOpen, setSettingsOpen] = useState(false);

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
        if (!response.ok) {
            showToast((await response.text()) || "Не удалось скачать файл", "error");
            return;
        }
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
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

    if (error && !file) {
        return (
            <main>
                <p className="form-error" role="alert">{error}</p>
                <p className="breadcrumb" style={{ marginTop: 16, marginBottom: 0 }}>
                    <Link href="/userFiles">← Вернуться к моим файлам</Link>
                </p>
            </main>
        );
    }
    if (!file) return <main><p className="empty-state">Загрузка…</p></main>;

    const limitReached = file.maxDownloads != null && file.downloadCount >= file.maxDownloads;
    const savedPercent = compressionPercent(file.size, file.storedSize);
    const shareHints = [];
    if (file.hasPassword) {
        shareHints.push("Файл защищён паролем — получателю нужно будет его ввести");
    }
    if (file.maxDownloads != null) {
        shareHints.push(`Осталось скачиваний по ссылке: ${Math.max(0, file.maxDownloads - file.downloadCount)} из ${file.maxDownloads}`);
    }

    return (
        <main>
            <div className="page-head">
                <p className="breadcrumb"><Link href="/userFiles">← Мои файлы</Link></p>
                <h1 className="file-title">{file.filename}</h1>
            </div>

            <dl className="profile-list">
                <div className="profile-row">
                    <dt>Размер</dt>
                    <dd>{formatSize(file.size)}</dd>
                </div>
                <div className="profile-row">
                    <dt>На диске</dt>
                    <dd>
                        {savedPercent != null
                            ? `${formatSize(file.storedSize)} (сжато на ${savedPercent}%)`
                            : "без сжатия"}
                    </dd>
                </div>
                <div className="profile-row">
                    <dt>Удалится</dt>
                    <dd>{formatDate(file.deleteAt)}</dd>
                </div>
                <div className="profile-row">
                    <dt>Пароль</dt>
                    <dd>{file.hasPassword ? "Задан — нужен для скачивания по ссылке" : "Не задан"}</dd>
                </div>
                <div className="profile-row">
                    <dt>Скачано по ссылкам</dt>
                    <dd>
                        {file.maxDownloads != null
                            ? `${file.downloadCount} из ${file.maxDownloads}${limitReached ? " — лимит исчерпан" : ""}`
                            : `${file.downloadCount} (без ограничений)`}
                    </dd>
                </div>
            </dl>

            {shareLink && (
                <div className="share-block" style={{ marginTop: 16 }}>
                    <div className="share-link" style={{ marginBottom: shareHints.length ? 8 : 0 }}>
                        <a href={shareLink}>{shareLink}</a>
                        <button type="button" className="btn-secondary btn-sm" onClick={copyLink}>Копировать</button>
                    </div>
                    {shareHints.length > 0 && <p className="share-hint">{shareHints.join(" · ")}</p>}
                </div>
            )}

            <div className="file-actions detail-actions">
                <button type="button" onClick={handleDownload}>Скачать</button>
                <button type="button" className="btn-secondary" onClick={handleRename}>Переименовать</button>
                <button type="button" className="btn-secondary" onClick={() => setSettingsOpen(true)}>Защита файла</button>
                <button type="button" className="btn-secondary" onClick={handleShare}>Поделиться</button>
                <button type="button" className="btn-danger" onClick={handleDelete}>Удалить</button>
            </div>

            {modal && (
                <Prompt
                    question={modal.question}
                    initial={modal.initial}
                    onOk={modal.onOk}
                    onCancel={modal.onCancel}
                />
            )}
            {settingsOpen && (
                <ProtectionModal
                    file={file}
                    onClose={() => setSettingsOpen(false)}
                    onSaved={(updated) => {
                        setFile(updated);
                        setSettingsOpen(false);
                        showToast("Настройки защиты сохранены");
                    }}
                />
            )}
        </main>
    );
}
