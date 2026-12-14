import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { downloadToFile } from "../src/fetchToFile.js";
import { JobManager } from "../src/jobs.js";
import { DownloadError } from "../src/ssrf.js";

const PAYLOAD = Buffer.from("Hello, FileTransfer! ".repeat(2000), "utf8");

function listen(server) {
    return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

function close(server) {
    return new Promise((resolve) => server.close(() => resolve()));
}

async function tempDir() {
    return fsp.mkdtemp(path.join(os.tmpdir(), "ft-downloader-"));
}

async function waitFor(check, timeoutMs = 6000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await check()) return true;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return false;
}

async function startOrigin() {
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, "http://localhost");
        if (url.pathname === "/file") {
            res.writeHead(200, {
                "Content-Type": "application/octet-stream",
                "Content-Length": PAYLOAD.length,
                "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent("архив данных.zip")}`,
            });
            res.end(PAYLOAD);
            return;
        }
        if (url.pathname === "/redirect") {
            res.writeHead(302, { Location: "/file" });
            res.end();
            return;
        }
        if (url.pathname === "/slow") {
            res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": 10_000_000 });
            const timer = setInterval(() => res.write(Buffer.alloc(1024)), 20);
            req.on("close", () => clearInterval(timer));
            return;
        }
        if (url.pathname === "/huge") {
            res.writeHead(200, { "Content-Type": "application/octet-stream" });
            res.end(Buffer.alloc(2048));
            return;
        }
        if (url.pathname === "/empty") {
            res.writeHead(200, { "Content-Type": "text/plain" });
            res.end();
            return;
        }
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("not found");
    });
    const port = await listen(server);
    return { server, port };
}

test("downloadToFile follows redirects, streams file and extracts UTF-8 filename", async () => {
    const dir = await tempDir();
    const { server, port } = await startOrigin();
    try {
        const dest = path.join(dir, "result.bin");
        const progress = [];
        const result = await downloadToFile({
            url: `http://127.0.0.1:${port}/redirect`,
            dest,
            maxBytes: 10 * 1024 * 1024,
            allowPrivateHosts: true,
            onProgress: (p) => progress.push(p),
        });
        assert.equal(result.filename, "архив данных.zip");
        assert.equal(result.size, PAYLOAD.length);
        assert.deepEqual(await fsp.readFile(dest), PAYLOAD);
        assert.ok(progress.length >= 1);
    } finally {
        await close(server);
        await fsp.rm(dir, { recursive: true, force: true });
    }
});

test("downloadToFile blocks localhost when private hosts are disallowed (SSRF)", async () => {
    const dir = await tempDir();
    const { server, port } = await startOrigin();
    try {
        for (const target of [`http://127.0.0.1:${port}/file`, `http://localhost:${port}/file`, `http://[::1]:${port}/file`]) {
            await assert.rejects(
                () => downloadToFile({ url: target, dest: path.join(dir, "x"), maxBytes: 1024 * 1024 }),
                (err) => err instanceof DownloadError && /внутренний|служебный|Не удалось найти/.test(err.message),
                target
            );
        }
    } finally {
        await close(server);
        await fsp.rm(dir, { recursive: true, force: true });
    }
});

test("downloadToFile reports HTTP errors, empty files and size limit", async () => {
    const dir = await tempDir();
    const { server, port } = await startOrigin();
    try {
        const opts = { allowPrivateHosts: true, connectTimeoutMs: 2000, idleTimeoutMs: 3000 };
        await assert.rejects(
            () => downloadToFile({ url: `http://127.0.0.1:${port}/missing`, dest: path.join(dir, "a"), maxBytes: 1024 * 1024, ...opts }),
            /HTTP 404/
        );
        await assert.rejects(
            () => downloadToFile({ url: `http://127.0.0.1:${port}/huge`, dest: path.join(dir, "b"), maxBytes: 1024, ...opts }),
            /больше допустимого размера/
        );
        await assert.rejects(
            () => downloadToFile({ url: `http://127.0.0.1:${port}/empty`, dest: path.join(dir, "c"), maxBytes: 1024 * 1024, ...opts }),
            /пустой файл/
        );
    } finally {
        await close(server);
        await fsp.rm(dir, { recursive: true, force: true });
    }
});

async function startMockBackend() {
    const callbacks = [];
    let rejectDone = false;
    const server = http.createServer((req, res) => {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
            const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
            callbacks.push({ url: req.url, token: req.headers["x-internal-token"], payload });
            const isDone = payload.status === "DONE";
            res.writeHead(isDone && rejectDone ? 409 : 200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: !(isDone && rejectDone) }));
        });
    });
    const port = await listen(server);
    return {
        server,
        callbacks,
        port,
        setRejectDone: (value) => { rejectDone = value; },
    };
}

function makeConfig(backendPort, dir, overrides = {}) {
    return {
        downloadDir: dir,
        token: "test-secret",
        callbackUrl: `http://127.0.0.1:${backendPort}/api/internal/downloads`,
        maxConcurrent: 1,
        maxFileSizeBytes: 10 * 1024 * 1024,
        connectTimeoutMs: 2000,
        idleTimeoutMs: 5000,
        maxRedirects: 5,
        callbackRetries: 2,
        allowPrivateHosts: true,
        ...overrides,
    };
}

test("JobManager downloads in background, stores UUID file and reports DONE", async () => {
    const dir = await tempDir();
    const origin = await startOrigin();
    const backend = await startMockBackend();
    try {
        const manager = new JobManager(makeConfig(backend.port, dir));
        await manager.init();
        const job = manager.enqueue(42, `http://127.0.0.1:${origin.port}/redirect`);
        assert.equal(job.status === "QUEUED" || job.status === "DOWNLOADING", true);

        assert.ok(await waitFor(() => job.status === "DONE" || job.status === "ERROR"), "job should finish");
        assert.equal(job.status, "DONE", job.error || "");

        const done = backend.callbacks.find((c) => c.payload.status === "DONE");
        assert.ok(done, "DONE callback expected");
        assert.equal(done.token, "test-secret");
        assert.equal(done.url, "/api/internal/downloads/42/status");
        assert.equal(done.payload.filename, "архив данных.zip");
        assert.equal(done.payload.size, PAYLOAD.length);
        assert.match(done.payload.uniqueFileName, /^[0-9a-f-]{36}$/);

        const stored = await fsp.readFile(path.join(dir, done.payload.uniqueFileName));
        assert.deepEqual(stored, PAYLOAD);
        const files = await fsp.readdir(dir);
        assert.equal(files.filter((f) => f.startsWith(".tmp-")).length, 0);
    } finally {
        await close(origin.server);
        await close(backend.server);
        await fsp.rm(dir, { recursive: true, force: true });
    }
});

test("JobManager reports ERROR for failed download and removes temp files", async () => {
    const dir = await tempDir();
    const origin = await startOrigin();
    const backend = await startMockBackend();
    try {
        const manager = new JobManager(makeConfig(backend.port, dir));
        await manager.init();
        const job = manager.enqueue(7, `http://127.0.0.1:${origin.port}/missing`);
        assert.ok(await waitFor(() => job.status === "ERROR"));
        const errorCb = backend.callbacks.find((c) => c.payload.status === "ERROR");
        assert.ok(errorCb);
        assert.match(errorCb.payload.error, /HTTP 404/);
        assert.deepEqual(await fsp.readdir(dir), []);
    } finally {
        await close(origin.server);
        await close(backend.server);
        await fsp.rm(dir, { recursive: true, force: true });
    }
});

test("JobManager rejects invalid URL synchronously", async () => {
    const dir = await tempDir();
    const manager = new JobManager(makeConfig(1, dir));
    try {
        assert.throws(() => manager.enqueue(1, "ftp://example.com/x"), /http:\/\/ и https:\/\//);
        assert.throws(() => manager.enqueue(1, "not-a-url"), DownloadError);
    } finally {
        await fsp.rm(dir, { recursive: true, force: true });
    }
});

test("JobManager cancel aborts active download and reports CANCELLED", async () => {
    const dir = await tempDir();
    const origin = await startOrigin();
    const backend = await startMockBackend();
    try {
        const manager = new JobManager(makeConfig(backend.port, dir));
        await manager.init();
        const job = manager.enqueue(99, `http://127.0.0.1:${origin.port}/slow`);
        assert.ok(await waitFor(() => job.status === "DOWNLOADING"));
        manager.cancel(job.id);
        assert.ok(await waitFor(() => job.status === "CANCELLED"));
        const cancelled = backend.callbacks.find((c) => c.payload.status === "CANCELLED");
        assert.ok(cancelled);
        await new Promise((r) => setTimeout(r, 100));
        assert.deepEqual(await fsp.readdir(dir), []);
    } finally {
        await close(origin.server);
        await close(backend.server);
        await fsp.rm(dir, { recursive: true, force: true });
    }
});

test("JobManager removes downloaded file when backend rejects DONE", async () => {
    const dir = await tempDir();
    const origin = await startOrigin();
    const backend = await startMockBackend();
    backend.setRejectDone(true);
    try {
        const manager = new JobManager(makeConfig(backend.port, dir));
        await manager.init();
        const job = manager.enqueue(5, `http://127.0.0.1:${origin.port}/file`);
        assert.ok(await waitFor(() => job.status === "ERROR"));
        await new Promise((r) => setTimeout(r, 100));
        assert.deepEqual(await fsp.readdir(dir), []);
    } finally {
        await close(origin.server);
        await close(backend.server);
        await fsp.rm(dir, { recursive: true, force: true });
    }
});
