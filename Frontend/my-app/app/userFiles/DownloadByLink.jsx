'use client';

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { formatSize } from "@/lib/format";
import { useToast } from "@/app/Toast";

const ACTIVE_STATUSES = new Set(["QUEUED", "DOWNLOADING"]);
const isActive = (task) => ACTIVE_STATUSES.has(task.status);

// Фоновая загрузка файла по ссылке: backend создаёт задачу, отдельный сервис downloader
// скачивает файл и кладёт его в хранилище, после чего он появляется в списке файлов.
export default function DownloadByLink({ onDownloaded }) {
    const showToast = useToast();
    const [url, setUrl] = useState("");
    const [timeLength, setTimeLength] = useState("60");
    const [submitting, setSubmitting] = useState(false);
    const [tasks, setTasks] = useState([]);

    const statusesRef = useRef(new Map());
    const initializedRef = useRef(false);
    const hasActiveRef = useRef(false);
    const onDownloadedRef = useRef(onDownloaded);
    onDownloadedRef.current = onDownloaded;

    const applyTasks = useCallback((list, { silent = false } = {}) => {
        const visible = [];
        for (const task of list) {
            const previous = statusesRef.current.get(task.id);
            if (!silent && previous) {
                if (previous !== "DONE" && task.status === "DONE") {
                    showToast(`Файл «${task.filename || "без имени"}» скачан и добавлен в ваши файлы`);
                    onDownloadedRef.current?.();
                } else if (previous !== "ERROR" && previous !== "CANCELLED" && task.status === "ERROR") {
                    showToast(task.error || "Не удалось скачать файл по ссылке", "error");
                }
            }
            statusesRef.current.set(task.id, task.status);
            // Успешно завершённые задачи уже видны в списке файлов
            if (task.status !== "DONE") {
                visible.push(task);
            }
        }
        hasActiveRef.current = visible.some(isActive);
        setTasks(visible);
    }, [showToast]);

    const refresh = useCallback(async () => {
        try {
            const response = await apiFetch("/api/downloads");
            if (response.ok) {
                const list = await response.json();
                // Тихим (без тостов) должен быть только самый первый опрос: задачи,
                // завершённые до открытия страницы, не должны всплывать уведомлениями.
                applyTasks(list, { silent: !initializedRef.current });
                initializedRef.current = true;
            }
        } catch {
            // сеть недоступна — попробуем при следующем опросе
        }
    }, [applyTasks]);

    useEffect(() => {
        refresh();
        const timer = setInterval(() => {
            if (hasActiveRef.current) {
                refresh();
            }
        }, 1500);
        return () => clearInterval(timer);
    }, [refresh]);

    async function handleSubmit(e) {
        e.preventDefault();
        const trimmed = url.trim();
        if (!trimmed) {
            showToast("Вставьте ссылку на файл", "error");
            return;
        }
        if (!/^https?:\/\//i.test(trimmed)) {
            showToast("Ссылка должна начинаться с http:// или https://", "error");
            return;
        }
        if (!timeLength || Number(timeLength) <= 0) {
            showToast("Укажите срок хранения файла в минутах", "error");
            return;
        }

        setSubmitting(true);
        try {
            const response = await apiFetch("/api/downloads", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ url: trimmed, timeLength: Number(timeLength) }),
            });
            if (!response.ok) {
                showToast((await response.text()) || "Не удалось запустить скачивание", "error");
                return;
            }
            const task = await response.json();
            initializedRef.current = true;
            statusesRef.current.set(task.id, task.status);
            hasActiveRef.current = true;
            setTasks((prev) => [task, ...prev.filter((t) => t.id !== task.id)]);
            setUrl("");
            showToast("Скачивание запущено в фоне");
        } catch {
            showToast("Сервер недоступен", "error");
        } finally {
            setSubmitting(false);
        }
    }

    async function handleDismiss(task) {
        try {
            const response = await apiFetch(`/api/downloads/${task.id}`, { method: "DELETE" });
            if (!response.ok && response.status !== 404) {
                showToast((await response.text()) || "Не удалось отменить задачу", "error");
                return;
            }
        } catch {
            showToast("Сервер недоступен", "error");
            return;
        }
        statusesRef.current.delete(task.id);
        setTasks((prev) => {
            const next = prev.filter((t) => t.id !== task.id);
            hasActiveRef.current = next.some(isActive);
            return next;
        });
        showToast(isActive(task) ? "Загрузка отменена" : "Задача убрана");
    }

    return (
        <section className="panel">
            <div className="panel-head">
                <h2>Скачать по ссылке</h2>
                <p className="panel-hint">
                    Вставьте ссылку на файл или архив — сервис скачает его в фоне и добавит в ваши файлы.
                </p>
            </div>

            <form className="download-form" onSubmit={handleSubmit} noValidate>
                <div className="field">
                    <label htmlFor="download-url">Ссылка на файл</label>
                    <input
                        id="download-url"
                        type="url"
                        inputMode="url"
                        placeholder="https://example.com/archive.zip"
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        disabled={submitting}
                    />
                </div>

                <div className="download-form-row">
                    <div className="field download-time-field">
                        <label htmlFor="download-time">Срок хранения, минут</label>
                        <input
                            id="download-time"
                            type="number"
                            min="1"
                            step="1"
                            value={timeLength}
                            onChange={(e) => setTimeLength(e.target.value)}
                            disabled={submitting}
                        />
                    </div>
                    <button type="submit" className="download-submit" disabled={submitting}>
                        {submitting ? "Запуск…" : "Скачать"}
                    </button>
                </div>
            </form>

            {tasks.length > 0 && (
                <ul className="task-list">
                    {tasks.map((task) => {
                        const active = isActive(task);
                        const failed = task.status === "ERROR";
                        const percent = task.totalBytes > 0
                            ? Math.min(100, Math.round((task.downloadedBytes / task.totalBytes) * 100))
                            : null;
                        return (
                            <li key={task.id} className={`task-item ${failed ? "task-item-error" : ""}`}>
                                <div className="task-head">
                                    <div className="task-info">
                                        <span className="task-url" title={task.url}>{task.url}</span>
                                        <span className="task-status">
                                            {task.status === "QUEUED" && "В очереди…"}
                                            {task.status === "DOWNLOADING" && (
                                                percent !== null
                                                    ? `Скачивается… ${percent}%`
                                                    : `Скачивается… ${formatSize(task.downloadedBytes || 0)}`
                                            )}
                                            {failed && (task.error || "Не удалось скачать файл")}
                                            {task.status === "CANCELLED" && "Отменено"}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        className="btn-ghost btn-sm"
                                        onClick={() => handleDismiss(task)}
                                    >
                                        {active ? "Отменить" : "Убрать"}
                                    </button>
                                </div>
                                {active && (
                                    <div
                                        className="progress"
                                        role="progressbar"
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        aria-valuenow={percent ?? undefined}
                                    >
                                        <div
                                            className={`progress-bar ${percent === null ? "progress-bar-indeterminate" : ""}`}
                                            style={percent === null ? undefined : { width: `${percent}%` }}
                                        />
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
