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
    assert.equal(filenameFromResponse(new URL("https://example.com/"), { "content-type": "text/html" }), "download.html");
});
