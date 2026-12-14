import { randomUUID } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { DownloadError, validateUrlSyntax } from "./ssrf.js";
import { downloadToFile } from "./fetchToFile.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ACTIVE_STATUSES = new Set(["QUEUED", "DOWNLOADING"]);

// Очередь задач скачивания. Все задачи живут в памяти процесса:
// источник истины по статусам и файлам — основной backend (таблица download_tasks).
export class JobManager {
    constructor(config, { download = downloadToFile, fetchFn = globalThis.fetch, logger = console } = {}) {
        this.config = config;
        this.download = download;
        this.fetchFn = fetchFn;
        this.logger = logger;
        this.jobs = new Map();
        this.byTaskId = new Map();
        this.queue = [];
        this.active = 0;
    }

    async init() {
        await fsp.mkdir(this.config.downloadDir, { recursive: true });
        // Подчищаем временные файлы, оставшиеся от прошлых запусков контейнера.
        try {
            const entries = await fsp.readdir(this.config.downloadDir);
            const now = Date.now();
            for (const name of entries) {
                if (!name.startsWith(".tmp-")) continue;
                const full = path.join(this.config.downloadDir, name);
                const stat = await fsp.stat(full).catch(() => null);
                if (stat && now - stat.mtimeMs > 60 * 60 * 1000) {
                    await fsp.unlink(full).catch(() => {});
                }
            }
        } catch (err) {
            this.logger.warn("Could not clean temp files:", err?.message || err);
        }
    }

    enqueue(taskId, rawUrl) {
        if (taskId === undefined || taskId === null || String(taskId).trim() === "") {
            throw new DownloadError("Не указан идентификатор задачи");
        }
        const url = validateUrlSyntax(rawUrl).toString();
        const key = String(taskId);
        const existing = this.byTaskId.get(key);
        if (existing) return existing;

        const job = {
            id: randomUUID(),
            taskId: key,
            url,
            status: "QUEUED",
            downloadedBytes: 0,
            totalBytes: null,
            filename: null,
            error: null,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            controller: new AbortController(),
            cancelled: false,
            finished: false,
        };
        this.jobs.set(job.id, job);
        this.byTaskId.set(key, job);
        this.queue.push(job);
        this.pump();
        return job;
    }

    cancel(jobId) {
        const job = this.jobs.get(jobId);
        if (!job) return false;
        if (job.finished) return true;
        job.cancelled = true;
        job.updatedAt = Date.now();
        if (job.status === "QUEUED") {
            job.finished = true;
            job.status = "CANCELLED";
            this.postStatus(job, { status: "CANCELLED" }, 1).catch(() => {});
        } else {
            job.controller.abort();
        }
        return true;
    }

    getStats() {
        return {
            active: this.active,
            queued: this.queue.filter((job) => ACTIVE_STATUSES.has(job.status)).length,
        };
    }

    pump() {
        while (this.active < this.config.maxConcurrent && this.queue.length > 0) {
            const job = this.queue.shift();
            if (job.status !== "QUEUED" || job.finished) continue;
            this.active += 1;
            this.runJob(job)
                .catch((err) => this.logger.error(`Job ${job.id} crashed:`, err))
                .finally(() => {
                    this.active -= 1;
                    this.pump();
                });
        }
    }

    async runJob(job) {
        job.status = "DOWNLOADING";
        job.updatedAt = Date.now();
        this.sendProgress(job);

        await fsp.mkdir(this.config.downloadDir, { recursive: true });
        const uniqueName = randomUUID();
        const tempPath = path.join(this.config.downloadDir, `.tmp-${uniqueName}.part`);
        const finalPath = path.join(this.config.downloadDir, uniqueName);

        let lastProgressSent = 0;
        try {
            const result = await this.download({
                url: job.url,
                dest: tempPath,
                maxBytes: this.config.maxFileSizeBytes,
                maxRedirects: this.config.maxRedirects,
                connectTimeoutMs: this.config.connectTimeoutMs,
                idleTimeoutMs: this.config.idleTimeoutMs,
                allowPrivateHosts: this.config.allowPrivateHosts,
                signal: job.controller.signal,
                onProgress: ({ downloaded, total }) => {
                    job.downloadedBytes = downloaded;
                    job.totalBytes = total;
                    job.updatedAt = Date.now();
                    const now = Date.now();
                    if (now - lastProgressSent >= 1000) {
                        lastProgressSent = now;
                        this.sendProgress(job);
                    }
                },
            });

            if (job.cancelled || job.controller.signal.aborted) {
                throw new DownloadError("Загрузка отменена");
            }

            // Файл появляется в общем хранилище только после успешной загрузки (атомарный rename).
            await fsp.rename(tempPath, finalPath);

            job.finished = true;
            job.filename = result.filename;
            job.downloadedBytes = result.size;
            job.totalBytes = result.size;
            job.updatedAt = Date.now();

            const accepted = await this.postStatus(
                job,
                {
                    status: "DONE",
                    uniqueFileName: uniqueName,
                    filename: result.filename,
                    size: result.size,
                    downloadedBytes: result.size,
                    totalBytes: result.size,
                },
                this.config.callbackRetries
            );

            if (!accepted) {
                await fsp.unlink(finalPath).catch(() => {});
                job.status = "ERROR";
                job.error = "Задача была отменена";
                this.logger.warn(`Job ${job.id} (task ${job.taskId}): backend rejected result, file removed`);
            } else {
                // Статус DONE выставляем только после того, как backend принял результат и создал файл
                job.status = "DONE";
                job.updatedAt = Date.now();
                this.logger.info(`Job ${job.id} (task ${job.taskId}) done: ${result.filename} (${result.size} bytes)`);
            }
        } catch (err) {
            await fsp.unlink(tempPath).catch(() => {});
            job.finished = true;
            if (job.cancelled || job.controller.signal.aborted) {
                job.status = "CANCELLED";
                job.error = null;
                await this.postStatus(
                    job,
                    {
                        status: "CANCELLED",
                        downloadedBytes: job.downloadedBytes,
                        totalBytes: job.totalBytes,
                    },
                    1
                );
                this.logger.info(`Job ${job.id} (task ${job.taskId}) cancelled`);
            } else {
                job.status = "ERROR";
                job.error = err instanceof DownloadError ? err.message : "Не удалось скачать файл по ссылке";
                if (!(err instanceof DownloadError)) {
                    this.logger.error(`Job ${job.id} failed unexpectedly:`, err);
                }
                await this.postStatus(
                    job,
                    {
                        status: "ERROR",
                        error: job.error,
                        downloadedBytes: job.downloadedBytes,
                        totalBytes: job.totalBytes,
                    },
                    this.config.callbackRetries
                );
                this.logger.info(`Job ${job.id} (task ${job.taskId}) failed: ${job.error}`);
            }
        } finally {
            job.updatedAt = Date.now();
        }
    }

    sendProgress(job) {
        if (job.finished) return;
        this.postStatus(
            job,
            {
                status: "DOWNLOADING",
                downloadedBytes: job.downloadedBytes,
                totalBytes: job.totalBytes,
            },
            1
        ).catch(() => {});
    }

    async postStatus(job, payload, attempts) {
        const url = `${this.config.callbackUrl}/${encodeURIComponent(job.taskId)}/status`;
        const body = JSON.stringify({ jobId: job.id, ...payload });
        for (let attempt = 0; attempt < attempts; attempt += 1) {
            try {
                const response = await this.fetchFn(url, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "X-Internal-Token": this.config.token,
                    },
                    body,
                    signal: AbortSignal.timeout(5000),
                });
                if (response.ok) return true;
                // Бэкенд окончательно отклонил результат: задача удалена/отменена или не прошла проверку.
                if (response.status === 400 || response.status === 404 || response.status === 409) {
                    return false;
                }
                if (response.status === 401 || response.status === 403) {
                    this.logger.error("Callback unauthorized: check DOWNLOADER_TOKEN on backend and downloader");
                    return false;
                }
            } catch {
                // Сеть/бэкенд временно недоступны — повторим попытку.
            }
            if (attempt < attempts - 1) {
                await sleep(Math.min(500 * 2 ** attempt, 4000));
            }
        }
        return false;
    }
}
