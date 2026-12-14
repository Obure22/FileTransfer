import test from "node:test";
import assert from "node:assert/strict";
import { validateUrlSyntax, isBlockedIp, DownloadError } from "../src/ssrf.js";

test("validateUrlSyntax accepts http/https and normalizes", () => {
    assert.equal(validateUrlSyntax("https://example.com/file.zip").hostname, "example.com");
    assert.equal(validateUrlSyntax("  http://example.com/a  ").protocol, "http:");
});

test("validateUrlSyntax rejects bad schemes, credentials and garbage", () => {
    for (const bad of ["", "   ", "ftp://example.com/a", "file:///etc/passwd", "javascript:alert(1)", "not a url"]) {
        assert.throws(() => validateUrlSyntax(bad), DownloadError, `должно отклоняться: ${bad}`);
    }
    assert.throws(() => validateUrlSyntax("https://user:pass@example.com/a"), /логин и пароль/);
    assert.throws(() => validateUrlSyntax("https://example.com/" + "a".repeat(2100)), /слишком длинная/);
});

test("isBlockedIp blocks private, loopback, link-local and reserved IPv4", () => {
    const blocked = [
        "0.0.0.0", "10.0.0.1", "100.64.0.1", "127.0.0.1", "127.255.255.254",
        "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.168.0.1",
        "192.0.0.1", "192.0.2.5", "192.88.99.1", "198.18.0.1", "198.51.100.1",
        "203.0.113.1", "224.0.0.1", "240.0.0.1", "255.255.255.255",
    ];
    for (const ip of blocked) {
        assert.equal(isBlockedIp(ip), true, `должен блокироваться: ${ip}`);
    }
    const allowed = ["1.1.1.1", "8.8.8.8", "172.32.0.1", "100.128.0.1", "192.169.1.1", "203.0.114.1"];
    for (const ip of allowed) {
        assert.equal(isBlockedIp(ip), false, `должен разрешаться: ${ip}`);
    }
});

test("isBlockedIp blocks private/special IPv6 and allows global unicast", () => {
    const blocked = [
        "::", "::1", "fc00::1", "fd12:3456::1", "fe80::1", "ff02::1",
        "::ffff:127.0.0.1", "::ffff:8.8.8.8", "::ffff:7f00:1",
        "64:ff9b::7f00:1", "2001:db8::1", "2001::1", "2001:10::1",
        "2001:20::1", "2001:2::1", "2002:7f00:1::1", "3fff::1", "fe80::1%eth0",
    ];
    for (const ip of blocked) {
        assert.equal(isBlockedIp(ip), true, `должен блокироваться: ${ip}`);
    }
    const allowed = ["2606:4700:4700::1111", "2001:4860:4860::8888", "2a00:1450:4010:c05::64"];
    for (const ip of allowed) {
        assert.equal(isBlockedIp(ip), false, `должен разрешаться: ${ip}`);
    }
    assert.equal(isBlockedIp("[::1]"), true);
});
