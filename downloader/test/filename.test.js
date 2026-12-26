import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeFilename, filenameFromResponse } from "../src/fetchToFile.js";

test("sanitizeFilename strips paths and dangerous characters", () => {
    assert.equal(sanitizeFilename("../../etc/passwd"), "passwd");
    assert.equal(sanitizeFilename("C:\\Users\\user\\report.pdf"), "report.pdf");
    assert.equal(sanitizeFilename("..\\..\\secret.txt"), "secret.txt");
    assert.equal(sanitizeFilename("bad<name>|?.txt"), "bad_name___.txt");
    assert.equal(sanitizeFilename("line\nbreak.txt"), "linebreak.txt");
    assert.equal(sanitizeFilename("..", "application/pdf"), "download.pdf");
    assert.equal(sanitizeFilename("", "text/html"), "download.html");
});

test("sanitizeFilename adds extension from content-type only when missing", () => {
    assert.equal(sanitizeFilename("archive", "application/zip"), "archive.zip");
    assert.equal(sanitizeFilename("photo", "image/jpeg; charset=binary"), "photo.jpg");
    assert.equal(sanitizeFilename("already.pdf", "text/html"), "already.pdf");
    assert.equal(sanitizeFilename("data.bin", "application/octet-stream"), "data.bin");
});

test("sanitizeFilename truncates very long names keeping extension", () => {
    const long = "a".repeat(300) + ".tar.gz";
    const result = sanitizeFilename(long);
    assert.ok(result.length <= 180);
    assert.ok(result.endsWith(".gz"));
});

test("filenameFromResponse prefers RFC 5987 filename* and decodes UTF-8", () => {
    const url = new URL("https://example.com/files/ignored.bin");
    const headers = {
        "content-disposition": `attachment; filename="fallback.bin"; filename*=UTF-8''${encodeURIComponent("Отчёт за 2026.pdf")}`,
        "content-type": "application/pdf",
    };
    assert.equal(filenameFromResponse(url, headers), "Отчёт за 2026.pdf");
});

test("filenameFromResponse falls back to quoted filename and URL path", () => {
    const url = new URL("https://example.com/path/My%20File.tar.gz?x=1");
    assert.equal(
        filenameFromResponse(url, { "content-disposition": 'attachment; filename="quoted name.zip"' }),
        "quoted name.zip"
    );
    assert.equal(filenameFromResponse(url, {}), "My File.tar.gz");
    assert.equal(filenameFromResponse(new URL("https://example.com/"), { "content-type": "text/html" }), "example.com.html");
});

test("filenameFromResponse ignores generic download endpoints and builds a readable name from the host", () => {
    assert.equal(
        filenameFromResponse(
            new URL("https://speed.cloudflare.com/__down?bytes=80000000"),
            { "content-type": "application/octet-stream" }
        ),
        "speed.cloudflare.com.bin"
    );
    assert.equal(
        filenameFromResponse(
            new URL("https://example.com/download.php?id=123"),
            { "content-type": "application/pdf" }
        ),
        "example.com.pdf"
    );
    assert.equal(
        filenameFromResponse(
            new URL("https://www.example.com/download/12345"),
            { "content-type": "application/zip" }
        ),
        "example.com.zip"
    );
    assert.equal(
        filenameFromResponse(
            new URL("https://cdn.example.com/objects/0f8fad5b-d9cb-469f-a165-70867728950e"),
            { "content-type": "image/jpeg" }
        ),
        "cdn.example.com.jpg"
    );
});

test("filenameFromResponse skips UUID and hash-like URL segments", () => {
    assert.equal(
        filenameFromResponse(
            new URL("https://cdn.example.com/files/a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6.zip"),
            { "content-type": "application/zip" }
        ),
        "cdn.example.com.zip"
    );
    assert.equal(
        filenameFromResponse(
            new URL("https://cdn.example.com/files/0f8fad5b-d9cb-469f-a165-70867728950e.tar.gz"),
            { "content-type": "application/gzip" }
        ),
        "cdn.example.com.gz"
    );
});

test("filenameFromResponse uses filename hints from query parameters", () => {
    assert.equal(
        filenameFromResponse(
            new URL("https://example.com/download?id=123&filename=Report%202026.pdf"),
            {}
        ),
        "Report 2026.pdf"
    );
    assert.equal(
        filenameFromResponse(
            new URL("https://example.com/download.php?file=archives/Project.zip"),
            { "content-type": "application/zip" }
        ),
        "Project.zip"
    );
    assert.equal(
        filenameFromResponse(
            new URL("https://example.com/get?name=photo&file=99"),
            { "content-type": "image/jpeg" }
        ),
        "photo.jpg"
    );
    assert.equal(
        filenameFromResponse(
            new URL("https://bucket.example.com/obj?response-content-disposition=attachment%3B%20filename%3D%22Photo.jpg%22"),
            {}
        ),
        "Photo.jpg"
    );
});

test("filenameFromResponse keeps meaningful URL names and header names", () => {
    assert.equal(
        filenameFromResponse(new URL("https://example.com/files/Node.gitignore"), {}),
        "Node.gitignore"
    );
    assert.equal(
        filenameFromResponse(
            new URL("https://example.com/download.php?token=abc"),
            { "content-disposition": 'attachment; filename="report.pdf"' }
        ),
        "report.pdf"
    );
    assert.equal(
        filenameFromResponse(
            new URL("https://example.com/file"),
            { "content-disposition": 'attachment; filename="download"', "content-type": "application/pdf" }
        ),
        "example.com.pdf"
    );
});
