'use client';

import Link from "next/link";
import { useState } from "react";
import { apiFetch } from "@/lib/api";
import { compressionPercent, formatDate, formatSize } from "@/lib/format";
import { useToast } from "@/app/Toast";
import Prompt from "@/app/Prompt";

const PAGE_SIZE = 5;

// Подсказка к только что созданной публичной ссылке: пароль и остаток скачиваний
function buildShareHint(file) {
    const parts = [];
    if (file.hasPassword) {
        parts.push("Файл защищён паролем — получателю нужно будет его ввести");
    }
    if (file.maxDownloads != null) {
        const remaining = Math.max(0, file.maxDownloads - file.downloadCount);
        parts.push(`Осталось скачиваний по ссылке: ${remaining} из ${file.maxDownloads}`);
    }
    return parts.join(" · ");
}

export default function FilesList({ files, onRefresh }) {
    const showToast = useToast();
    const [shareLink, setShareLink] = useState("");
    const [shareHint, setShareHint] = useState("");
    // Открытое модальное окно: { question, initial, onOk } либо null
    const [modal, setModal] = useState(null);
    const [query, setQuery] = useState("");
    const [page, setPage] = useState(1);

    const normalizedQuery = query.trim().toLowerCase();
    const filtered = normalizedQuery
        ? files.filter((file) => (file.filename || "").toLowerCase().includes(normalizedQuery))
        : files;
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const pageItems = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
    const rangeFrom = filtered.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
    const rangeTo = Math.min(filtered.length, currentPage * PAGE_SIZE);

    function handleQueryChange(e) {
        setQuery(e.target.value);
        setPage(1);
    }

    async function handleDelete(fileId) {
        const response = await apiFetch(`/api/files/${fileId}`, { method: "DELETE" });
        if (response.ok) {
            showToast("Файл удалён");
            setShareLink("");
            setShareHint("");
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

    function handleShare(file) {
        setModal({
            question: "Срок действия ссылки, в минутах:",
            initial: "60",
            onOk: async (minutes) => {
                setModal(null);
                if (!minutes || Number(minutes) <= 0) return;
                const response = await apiFetch(
                    `/api/files/${file.id}/share?minutes=${encodeURIComponent(minutes)}`,
                    { method: "POST" }
                );
                if (response.ok) {
                    const data = await response.json();
                    setShareLink(`${window.location.origin}/share/${data.token}`);
                    setShareHint(buildShareHint(file));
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
        if (response.headers.get("X-Download-Throttled") === "1") {
            showToast("Суточный лимит трафика исчерпан — скорость скачивания ограничена до 256 КБ/с");
        }
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        // Трафик изменился — обновляем полоску в шапке
        window.dispatchEvent(new Event("subscription:changed"));
    }

    return (
        <div>
            {files.length > 0 && (
                <div className="list-toolbar">
                    <input
                        type="search"
                        className="list-search"
                        placeholder="Поиск по названию файла"
                        aria-label="Поиск по названию файла"
                        value={query}
                        onChange={handleQueryChange}
                    />
                    {normalizedQuery && (
                        <span className="list-toolbar-count">Найдено: {filtered.length}</span>
                    )}
                </div>
            )}

            {shareLink && (
                <div className="share-block">
                    <div className="share-link">
                        <a href={shareLink}>{shareLink}</a>
                        <button type="button" className="btn-secondary btn-sm" onClick={copyLink}>Копировать</button>
                    </div>
                    {shareHint && <p className="share-hint">{shareHint}</p>}
                </div>
            )}

            {files.length === 0 ? (
                <p className="empty-state">Файлов пока нет — загрузите первый файл или скачайте его через расширение для браузера.</p>
            ) : filtered.length === 0 ? (
                <p className="empty-state">Ничего не найдено по запросу «{query.trim()}».</p>
            ) : (
                <>
                    <ul>
                        {pageItems.map((file) => (
                            <li key={file.id} className="file-item">
                                <div className="file-info">
                                    <h3 className="file-name">
                                        <Link href={`/userFile/${file.id}`}>{file.filename}</Link>
                                    </h3>
                                    <p className="file-meta">
                                        {formatSize(file.size)} · удалится {formatDate(file.deleteAt)}
                                        {compressionPercent(file.size, file.storedSize) != null
                                            && ` · сжато на ${compressionPercent(file.size, file.storedSize)}%`}
                                    </p>
                                    {(file.hasPassword || file.maxDownloads != null || file.downloadCount > 0) && (
                                        <p className="file-badges">
                                            {file.hasPassword && <span className="file-badge">Пароль</span>}
                                            {file.maxDownloads != null ? (
                                                <span className={`file-badge ${file.downloadCount >= file.maxDownloads ? "file-badge-warn" : ""}`}>
                                                    Скачано {file.downloadCount} из {file.maxDownloads}
                                                </span>
                                            ) : (
                                                <span className="file-badge">Скачано: {file.downloadCount}</span>
                                            )}
                                        </p>
                                    )}
                                </div>
                                <div className="file-actions">
                                    <button type="button" onClick={() => handleDownload(file.id, file.filename)}>Скачать</button>
                                    <button type="button" className="btn-secondary" onClick={() => handleRename(file.id, file.filename)}>Изменить</button>
                                    <button type="button" className="btn-secondary" onClick={() => handleShare(file)}>Поделиться</button>
                                    <button type="button" className="btn-danger" onClick={() => handleDelete(file.id)}>Удалить</button>
                                </div>
                            </li>
                        ))}
                    </ul>
                    {filtered.length > PAGE_SIZE && (
                        <nav className="pagination" aria-label="Постраничная навигация">
                            <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => setPage(currentPage - 1)}
                                disabled={currentPage <= 1}
                            >
                                ← Назад
                            </button>
                            <span className="pagination-info">
                                Страница {currentPage} из {totalPages} · показано {rangeFrom}–{rangeTo} из {filtered.length}
                            </span>
                            <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => setPage(currentPage + 1)}
                                disabled={currentPage >= totalPages}
                            >
                                Вперёд →
                            </button>
                        </nav>
                    )}
                </>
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
