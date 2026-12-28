'use client';

import Link from "next/link";
import { useState } from "react";
import { apiFetch } from "@/lib/api";
import { compressionPercent } from "@/lib/format";
import { useToast } from "@/app/Toast";
import Prompt from "@/app/Prompt";
import { useI18n } from "@/app/LanguageProvider";

const PAGE_SIZE = 5;

// Подсказка к только что созданной публичной ссылке: пароль и остаток скачиваний
function buildShareHint(file, t) {
    const parts = [];
    if (file.hasPassword) {
        parts.push(t("files.sharedPasswordHint"));
    }
    if (file.maxDownloads != null) {
        const remaining = Math.max(0, file.maxDownloads - file.downloadCount);
        parts.push(t("files.sharedDownloadsHint", { remaining, max: file.maxDownloads }));
    }
    return parts.join(" · ");
}

export default function FilesList({ files, onRefresh }) {
    const { t, formatDate, formatSize, localizeError } = useI18n();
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
            showToast(t("common.deleted"));
            setShareLink("");
            setShareHint("");
            onRefresh();
        } else {
            showToast(localizeError(await response.text()), "error");
        }
    }

    function handleRename(fileId, currentName) {
        setModal({
            question: t("common.renameQuestion"),
            initial: currentName,
            onOk: async (newName) => {
                setModal(null);
                if (!newName || newName === currentName) return;
                const response = await apiFetch(
                    `/api/files/${fileId}?newName=${encodeURIComponent(newName)}`,
                    { method: "PATCH" }
                );
                if (response.ok) {
                    showToast(t("common.renamed"));
                    onRefresh();
                } else {
                    showToast(localizeError(await response.text()), "error");
                }
            },
            onCancel: () => setModal(null),
        });
    }

    function handleShare(file) {
        setModal({
            question: t("common.shareQuestion"),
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
                    setShareHint(buildShareHint(file, t));
                    showToast(t("common.linkCreated"));
                } else {
                    showToast(localizeError(await response.text()), "error");
                }
            },
            onCancel: () => setModal(null),
        });
    }

    function copyLink() {
        navigator.clipboard.writeText(shareLink)
            .then(() => showToast(t("common.copiedLink")))
            .catch(() => showToast(t("common.copyLinkFailed"), "error"));
    }

    async function handleDownload(fileId, fileName) {
        const response = await apiFetch(`/api/files/${fileId}`);
        if (!response.ok) {
            showToast(localizeError(await response.text()), "error");
            return;
        }
        if (response.headers.get("X-Download-Throttled") === "1") {
            showToast(t("files.downloadThrottled"));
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
                        placeholder={t("files.searchPlaceholder")}
                        aria-label={t("files.searchPlaceholder")}
                        value={query}
                        onChange={handleQueryChange}
                    />
                    {normalizedQuery && (
                        <span className="list-toolbar-count">
                            {t("files.foundCount", { count: filtered.length })}
                        </span>
                    )}
                </div>
            )}

            {shareLink && (
                <div className="share-block">
                    <div className="share-link">
                        <a href={shareLink}>{shareLink}</a>
                        <button type="button" className="btn-secondary btn-sm" onClick={copyLink}>
                            {t("common.copy")}
                        </button>
                    </div>
                    {shareHint && <p className="share-hint">{shareHint}</p>}
                </div>
            )}

            {files.length === 0 ? (
                <p className="empty-state">{t("files.empty")}</p>
            ) : filtered.length === 0 ? (
                <p className="empty-state">{t("files.notFound", { query: query.trim() })}</p>
            ) : (
                <>
                    <ul>
                        {pageItems.map((file) => {
                            const savedPercent = compressionPercent(file.size, file.storedSize);
                            return (
                                <li key={file.id} className="file-item">
                                    <div className="file-info">
                                        <h3 className="file-name">
                                            <Link href={`/userFile/${file.id}`}>{file.filename}</Link>
                                        </h3>
                                        <p className="file-meta">
                                            {t("files.metaDeleted", {
                                                size: formatSize(file.size),
                                                date: formatDate(file.deleteAt),
                                            })}
                                            {savedPercent != null && t("files.metaCompressed", { percent: savedPercent })}
                                        </p>
                                        {(file.hasPassword || file.maxDownloads != null || file.downloadCount > 0) && (
                                            <p className="file-badges">
                                                {file.hasPassword && <span className="file-badge">{t("files.badgePassword")}</span>}
                                                {file.maxDownloads != null ? (
                                                    <span className={`file-badge ${file.downloadCount >= file.maxDownloads ? "file-badge-warn" : ""}`}>
                                                        {t("files.badgeDownloadedOf", { count: file.downloadCount, max: file.maxDownloads })}
                                                    </span>
                                                ) : (
                                                    <span className="file-badge">
                                                        {t("files.badgeDownloaded", { count: file.downloadCount })}
                                                    </span>
                                                )}
                                            </p>
                                        )}
                                    </div>
                                    <div className="file-actions">
                                        <button type="button" onClick={() => handleDownload(file.id, file.filename)}>
                                            {t("common.download")}
                                        </button>
                                        <button type="button" className="btn-secondary" onClick={() => handleRename(file.id, file.filename)}>
                                            {t("files.listRename")}
                                        </button>
                                        <button type="button" className="btn-secondary" onClick={() => handleShare(file)}>
                                            {t("common.share")}
                                        </button>
                                        <button type="button" className="btn-danger" onClick={() => handleDelete(file.id)}>
                                            {t("common.delete")}
                                        </button>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                    {filtered.length > PAGE_SIZE && (
                        <nav className="pagination" aria-label={t("files.paginationAria")}>
                            <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => setPage(currentPage - 1)}
                                disabled={currentPage <= 1}
                            >
                                {t("files.prev")}
                            </button>
                            <span className="pagination-info">
                                {t("files.pageInfo", {
                                    current: currentPage,
                                    total: totalPages,
                                    from: rangeFrom,
                                    to: rangeTo,
                                    count: filtered.length,
                                })}
                            </span>
                            <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => setPage(currentPage + 1)}
                                disabled={currentPage >= totalPages}
                            >
                                {t("files.next")}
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
