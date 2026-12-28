'use client';

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { parseServerDate } from "@/lib/format";
import { useToast } from "@/app/Toast";
import { useI18n } from "@/app/LanguageProvider";

const ACTIVE_STATUSES = new Set(["QUEUED", "DOWNLOADING"]);
// Ошибки показываем на странице 15 минут, затем задача просто перестаёт отображаться
const ERROR_VISIBLE_MS = 15 * 60 * 1000;
// Столько времени показываем строку «Готово» после завершения загрузки
const DONE_VISIBLE_MS = 3500;
// Если при открытии страницы задача завершилась совсем недавно — обновим список файлов
const FRESH_DONE_REFRESH_MS = 30 * 1000;

function taskTitle(task, t) {
    if (task.filename) return task.filename;
    try {
        const url = new URL(task.url);
        const last = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() || "");
        return last || url.hostname;
    } catch {
        return task.url || t("downloads.taskFallback", { id: task.id });
    }
}

function taskHost(task) {
    try {
        return new URL(task.url).hostname;
    } catch {
        return "";
    }
}

function isFresh(task, now, maxAgeMs) {
    const date = parseServerDate(task.updatedAt);
    return !!date && now - date.getTime() <= maxAgeMs;
}

function isRecentError(task, now) {
    return isFresh(task, now, ERROR_VISIBLE_MS);
}

// Фоновые загрузки, запущенные расширением: показываем прогресс на странице
// «Мои файлы», пока задача активна, и обновляем список файлов по завершении.
export default function ActiveDownloads({ onFilesChanged }) {
    const { t, formatSize, localizeError } = useI18n();
    const showToast = useToast();
    const [activeTasks, setActiveTasks] = useState([]);
    const [doneTasks, setDoneTasks] = useState([]);
    const [errorTasks, setErrorTasks] = useState([]);
    const [cancellingIds, setCancellingIds] = useState(() => new Set());

    const prevActiveRef = useRef(new Map());
    const activeCountRef = useRef(0);
    const dismissedRef = useRef(new Set());
    const inFlightRef = useRef(false);
    // ID задач, уже виденных компонентом: нужны, чтобы заметить быструю загрузку,
    // которая успела завершиться между опросами (её не видели активной)
    const knownIdsRef = useRef(new Set());
    const initializedRef = useRef(false);
    const doneTimersRef = useRef(new Map());
    const onFilesChangedRef = useRef(onFilesChanged);
    onFilesChangedRef.current = onFilesChanged;

    const removeDoneTask = useCallback((id) => {
        setDoneTasks((prev) => prev.filter((task) => task.id !== id));
        const timer = doneTimersRef.current.get(id);
        if (timer) {
            clearTimeout(timer);
            doneTimersRef.current.delete(id);
        }
    }, []);

    const markDone = useCallback((task) => {
        setDoneTasks((prev) => (prev.some((item) => item.id === task.id) ? prev : [...prev, task]));
        const existing = doneTimersRef.current.get(task.id);
        if (existing) clearTimeout(existing);
        const timer = setTimeout(() => removeDoneTask(task.id), DONE_VISIBLE_MS);
        doneTimersRef.current.set(task.id, timer);
    }, [removeDoneTask]);

    useEffect(() => () => {
        doneTimersRef.current.forEach((timer) => clearTimeout(timer));
        doneTimersRef.current.clear();
    }, []);

    const poll = useCallback(async () => {
        if (inFlightRef.current) return;
        inFlightRef.current = true;
        try {
            const response = await apiFetch(`/api/downloads`);
            if (!response.ok) return;
            const data = await response.json();
            if (!Array.isArray(data)) return;

            const now = Date.now();
            const activeNow = data.filter((task) => ACTIVE_STATUSES.has(task.status));
            const prev = prevActiveRef.current;
            const firstPoll = !initializedRef.current;
            const newlySeen = firstPoll ? [] : data.filter((task) => !knownIdsRef.current.has(task.id));
            const newlySeenIds = new Set(newlySeen.map((task) => task.id));
            const finished = data.filter(
                (task) => task.status === "DONE" && (prev.has(task.id) || newlySeenIds.has(task.id))
            );
            const failed = data.filter(
                (task) => task.status === "ERROR" && (prev.has(task.id) || newlySeenIds.has(task.id))
            );

            // При первой загрузке списка файл мог быть скачан только что — обновим список,
            // но не показываем тост для старых завершённых задач из истории
            if (firstPoll && data.some((task) => task.status === "DONE" && isFresh(task, now, FRESH_DONE_REFRESH_MS))) {
                onFilesChangedRef.current?.();
            }

            finished.forEach((task) => {
                markDone(task);
                showToast(t("downloads.toastDownloaded", { filename: task.filename || taskTitle(task, t) }));
            });
            failed.forEach((task) => {
                showToast(localizeError(task.error) || t("downloads.error"), "error");
            });
            if (finished.length > 0) {
                onFilesChangedRef.current?.();
            }

            data.forEach((task) => knownIdsRef.current.add(task.id));
            initializedRef.current = true;

            setErrorTasks(
                data.filter((task) =>
                    task.status === "ERROR" &&
                    !dismissedRef.current.has(task.id) &&
                    isRecentError(task, now)
                )
            );
            setActiveTasks(activeNow);
            activeCountRef.current = activeNow.length;
            prevActiveRef.current = new Map(activeNow.map((task) => [task.id, task]));
        } catch {
            // сеть недоступна — попробуем при следующем опросе
        } finally {
            inFlightRef.current = false;
        }
    }, [markDone, showToast, t, localizeError]);

    // Пока есть активные загрузки — опрашиваем раз в секунду, иначе реже.
    // При возврате на вкладку проверяем сразу же.
    useEffect(() => {
        let cancelled = false;
        let timer = null;

        const tick = async () => {
            if (!cancelled && document.visibilityState === "visible") {
                await poll();
            }
            if (cancelled) return;
            timer = setTimeout(tick, activeCountRef.current > 0 ? 1000 : 2000);
        };
        tick();

        const wake = () => {
            if (document.visibilityState === "visible") poll();
        };
        window.addEventListener("focus", wake);
        document.addEventListener("visibilitychange", wake);
        return () => {
            cancelled = true;
            if (timer) clearTimeout(timer);
            window.removeEventListener("focus", wake);
            document.removeEventListener("visibilitychange", wake);
        };
    }, [poll]);

    const handleCancel = useCallback(async (id) => {
        setCancellingIds((prev) => new Set(prev).add(id));
        try {
            const response = await apiFetch(`/api/downloads/${id}`, { method: "DELETE" });
            if (response.ok) {
                showToast(t("downloads.toastCanceled"));
                prevActiveRef.current.delete(id);
                activeCountRef.current = Math.max(0, activeCountRef.current - 1);
                setActiveTasks((prev) => prev.filter((task) => task.id !== id));
            } else {
                showToast(localizeError(await response.text()) || t("downloads.toastCancelFailed"), "error");
            }
        } catch {
            showToast(t("downloads.toastCancelFailed"), "error");
        } finally {
            setCancellingIds((prev) => {
                const next = new Set(prev);
                next.delete(id);
                return next;
            });
        }
    }, [showToast, t, localizeError]);

    const handleDismissError = useCallback(async (id) => {
        dismissedRef.current.add(id);
        setErrorTasks((prev) => prev.filter((task) => task.id !== id));
        try {
            await apiFetch(`/api/downloads/${id}`, { method: "DELETE" });
        } catch {
            // задача скрыта в этой сессии; со временем исчезнет сама
        }
    }, []);

    if (activeTasks.length === 0 && doneTasks.length === 0 && errorTasks.length === 0) {
        return null;
    }

    return (
        <section className="downloads-section">
            <div className="section-head">
                <h2>{t("downloads.heading")}</h2>
                {activeTasks.length > 0 && <span className="count-badge">{activeTasks.length}</span>}
            </div>
            <ul className="downloads-list">
                {activeTasks.map((task) => {
                    const downloaded = task.downloadedBytes || 0;
                    const total = task.totalBytes || 0;
                    const hasTotal = total > 0;
                    const percent = hasTotal ? Math.min(100, Math.floor((downloaded / total) * 100)) : 0;
                    const host = taskHost(task);
                    const queued = task.status === "QUEUED";
                    return (
                        <li key={task.id} className="download-task">
                            <div className="download-task-head">
                                <div className="download-task-info">
                                    <span className="download-task-name">{taskTitle(task, t)}</span>
                                    {host && <span className="download-task-host">{host}</span>}
                                </div>
                                <button
                                    type="button"
                                    className="btn-secondary btn-sm"
                                    onClick={() => handleCancel(task.id)}
                                    disabled={cancellingIds.has(task.id)}
                                >
                                    {cancellingIds.has(task.id) ? t("downloads.cancelling") : t("downloads.cancel")}
                                </button>
                            </div>
                            <div className="progress download-progress">
                                {!queued && !hasTotal ? (
                                    <div className="progress-bar progress-bar-indeterminate" />
                                ) : (
                                    <div
                                        className="progress-bar"
                                        style={{ width: `${queued ? 0 : percent}%` }}
                                    />
                                )}
                            </div>
                            <p className="download-task-meta">
                                {queued
                                    ? t("downloads.queued")
                                    : hasTotal
                                        ? t("downloads.progress", {
                                            percent,
                                            downloaded: formatSize(downloaded),
                                            total: formatSize(total),
                                        })
                                        : downloaded > 0
                                            ? t("downloads.downloadingWithSize", { size: formatSize(downloaded) })
                                            : t("downloads.downloading")}
                            </p>
                        </li>
                    );
                })}
                {doneTasks.map((task) => (
                    <li key={`done-${task.id}`} className="download-task download-task-done">
                        <div className="download-task-head">
                            <div className="download-task-info">
                                <span className="download-task-name">{task.filename || taskTitle(task, t)}</span>
                                <span className="download-task-status">{t("downloads.done")}</span>
                            </div>
                        </div>
                        <div className="progress download-progress">
                            <div className="progress-bar" style={{ width: "100%" }} />
                        </div>
                    </li>
                ))}
                {errorTasks.map((task) => (
                    <li key={`error-${task.id}`} className="download-task download-task-error">
                        <div className="download-task-head">
                            <div className="download-task-info">
                                <span className="download-task-name">{taskTitle(task, t)}</span>
                                <span className="download-task-status">
                                    {localizeError(task.error) || t("downloads.error")}
                                </span>
                            </div>
                            <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => handleDismissError(task.id)}
                            >
                                {t("downloads.hide")}
                            </button>
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}
