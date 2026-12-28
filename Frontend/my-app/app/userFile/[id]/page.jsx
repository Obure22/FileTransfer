'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { compressionPercent } from "@/lib/format";
import { useToast } from "@/app/Toast";
import Prompt from "@/app/Prompt";
import ProtectionModal from "./ProtectionModal.jsx";
import { useI18n } from "@/app/LanguageProvider";

export default function FilePage() {
    const { id } = useParams();
    const router = useRouter();
    const { t, formatDate, formatSize, localizeError } = useI18n();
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
                    setError(localizeError(await res.text()) || t("common.downloadFailed"));
                }
            } catch {
                setError(t("common.serverUnavailable"));
            }
        }
        load();
    }, [id, t, localizeError]);

    async function handleDownload() {
        const response = await apiFetch(`/api/files/${id}`);
        if (!response.ok) {
            showToast(localizeError(await response.text()) || t("common.downloadFailed"), "error");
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
            question: t("common.renameQuestion"),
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
                    showToast(t("common.renamed"));
                } else {
                    showToast(localizeError(await response.text()), "error");
                }
            },
            onCancel: () => setModal(null),
        });
    }

    function handleShare() {
        setModal({
            question: t("common.shareQuestion"),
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
                    showToast(t("common.linkCreated"));
                } else {
                    showToast(localizeError(await response.text()), "error");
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
            showToast(localizeError(await response.text()), "error");
        }
    }

    function copyLink() {
        navigator.clipboard.writeText(shareLink)
            .then(() => showToast(t("common.copiedLink")))
            .catch(() => showToast(t("common.copyLinkFailed"), "error"));
    }

    if (error && !file) {
        return (
            <main>
                <p className="form-error" role="alert">{error}</p>
                <p className="breadcrumb" style={{ marginTop: 16, marginBottom: 0 }}>
                    <Link href="/userFiles">{t("file.backToFiles")}</Link>
                </p>
            </main>
        );
    }
    if (!file) return <main><p className="empty-state">{t("common.loading")}</p></main>;

    const limitReached = file.maxDownloads != null && file.downloadCount >= file.maxDownloads;
    const savedPercent = compressionPercent(file.size, file.storedSize);
    const shareHints = [];
    if (file.hasPassword) {
        shareHints.push(t("files.sharedPasswordHint"));
    }
    if (file.maxDownloads != null) {
        shareHints.push(t("files.sharedDownloadsHint", {
            remaining: Math.max(0, file.maxDownloads - file.downloadCount),
            max: file.maxDownloads,
        }));
    }

    return (
        <main>
            <div className="page-head">
                <p className="breadcrumb"><Link href="/userFiles">{t("file.breadcrumb")}</Link></p>
                <h1 className="file-title">{file.filename}</h1>
            </div>

            <dl className="profile-list">
                <div className="profile-row">
                    <dt>{t("file.size")}</dt>
                    <dd>{formatSize(file.size)}</dd>
                </div>
                <div className="profile-row">
                    <dt>{t("file.onDisk")}</dt>
                    <dd>
                        {savedPercent != null
                            ? t("file.compressedValue", { size: formatSize(file.storedSize), percent: savedPercent })
                            : t("file.noCompression")}
                    </dd>
                </div>
                <div className="profile-row">
                    <dt>{t("file.deleteAt")}</dt>
                    <dd>{formatDate(file.deleteAt)}</dd>
                </div>
                <div className="profile-row">
                    <dt>{t("file.password")}</dt>
                    <dd>{file.hasPassword ? t("file.passwordSet") : t("file.passwordNotSet")}</dd>
                </div>
                <div className="profile-row">
                    <dt>{t("file.downloadedByLinks")}</dt>
                    <dd>
                        {file.maxDownloads != null
                            ? `${t("file.downloadsLimitValue", { count: file.downloadCount, max: file.maxDownloads })}${limitReached ? t("file.limitReachedSuffix") : ""}`
                            : t("file.downloadsUnlimited", { count: file.downloadCount })}
                    </dd>
                </div>
            </dl>

            {shareLink && (
                <div className="share-block" style={{ marginTop: 16 }}>
                    <div className="share-link" style={{ marginBottom: shareHints.length ? 8 : 0 }}>
                        <a href={shareLink}>{shareLink}</a>
                        <button type="button" className="btn-secondary btn-sm" onClick={copyLink}>
                            {t("common.copy")}
                        </button>
                    </div>
                    {shareHints.length > 0 && <p className="share-hint">{shareHints.join(" · ")}</p>}
                </div>
            )}

            <div className="file-actions detail-actions">
                <button type="button" onClick={handleDownload}>{t("common.download")}</button>
                <button type="button" className="btn-secondary" onClick={handleRename}>{t("files.listRename")}</button>
                <button type="button" className="btn-secondary" onClick={() => setSettingsOpen(true)}>{t("file.protection")}</button>
                <button type="button" className="btn-secondary" onClick={handleShare}>{t("common.share")}</button>
                <button type="button" className="btn-danger" onClick={handleDelete}>{t("common.delete")}</button>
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
                        showToast(t("file.protectionSaved"));
                    }}
                />
            )}
        </main>
    );
}
