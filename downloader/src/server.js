import http from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { loadConfig } from "./config.js";
import { DownloadError } from "./ssrf.js";
import { JobManager } from "./jobs.js";

const config = loadConfig();

if (!config.token) {
    console.error("INTERNAL_TOKEN is required (set DOWNLOADER_TOKEN in .env)");
    process.exit(1);
}

const manager = new JobManager(config);
await manager.init();

function tokenValid(provided) {
    if (typeof provided !== "string" || !provided) return false;
    const a = createHash("sha256").update(provided).digest();
    const b = createHash("sha256").update(config.token).digest();
    return timingSafeEqual(a, b);
}

function sendJson(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
    });
    res.end(body);
}

function readJson(req, limit = 16 * 1024) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on("data", (chunk) => {
            size += chunk.length;
            if (size > limit) {
                reject(new DownloadError("Слишком большой запрос"));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => {
            try {
                const text = Buffer.concat(chunks).toString("utf8");
                resolve(text ? JSON.parse(text) : {});
            } catch {
                reject(new DownloadError("Некорректный JSON в теле запроса"));
            }
        });
        req.on("error", reject);
    });
}

const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, "http://localhost");
        const parts = url.pathname.split("/").filter(Boolean);

        if (req.method === "GET" && url.pathname === "/health") {
            return sendJson(res, 200, { status: "ok", ...manager.getStats() });
        }

        if (!tokenValid(req.headers["x-internal-token"])) {
            return sendJson(res, 401, { error: "unauthorized" });
        }

        if (req.method === "POST" && url.pathname === "/jobs") {
            let body;
            try {
                body = await readJson(req);
            } catch (err) {
                return sendJson(res, 400, { error: err.message });
            }
            try {
                const job = manager.enqueue(body.taskId, body.url);
                return sendJson(res, 202, { jobId: job.id, status: job.status });
            } catch (err) {
                if (err instanceof DownloadError) {
                    return sendJson(res, 400, { error: err.message });
                }
                throw err;
            }
        }

        if (parts[0] === "jobs" && parts.length === 2) {
            const job = manager.jobs.get(parts[1]);
            if (!job) return sendJson(res, 404, { error: "not found" });

            if (req.method === "GET") {
                return sendJson(res, 200, {
                    jobId: job.id,
                    taskId: job.taskId,
                    status: job.status,
                    downloadedBytes: job.downloadedBytes,
                    totalBytes: job.totalBytes,
                    filename: job.filename,
                    error: job.error,
                });
            }
            if (req.method === "DELETE") {
                manager.cancel(job.id);
                return sendJson(res, 200, { ok: true });
            }
        }

        return sendJson(res, 404, { error: "not found" });
    } catch (err) {
        console.error("Request error:", err);
        if (!res.headersSent) {
            sendJson(res, 500, { error: "internal error" });
        }
    }
});

server.listen(config.port, "0.0.0.0", () => {
    console.log(`FileTransfer downloader listening on :${config.port}`);
});

function shutdown() {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
