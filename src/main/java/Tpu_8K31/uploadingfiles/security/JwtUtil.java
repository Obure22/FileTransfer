package Tpu_8K31.uploadingfiles.security;


import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Date;


@Component
public class JwtUtil {
    // Срок жизни токена сайта (cookie) — 1 час
    private static final long SESSION_TOKEN_TTL_MILLIS = 1000L * 60 * 60;
    // Срок жизни токена браузерного расширения — 1 год
    private static final long EXTENSION_TOKEN_TTL_MILLIS = 1000L * 60 * 60 * 24 * 365;
    private static final String SCOPE_CLAIM = "scope";
    private static final String SCOPE_SESSION = "session";
    private static final String SCOPE_EXTENSION = "extension";
    // Минимальная длина секрета для HMAC-SHA256 — 256 бит
    private static final int MIN_SECRET_BYTES = 32;

    private final SecretKey signKey;

    public JwtUtil(@Value("${jwt.secret:}") String secret) {
        if (secret == null || secret.isBlank()) {
            throw new IllegalStateException(
                    "Не задан секрет подписи JWT: установите переменную окружения JWT_SECRET");
        }
        byte[] keyBytes = secret.getBytes(StandardCharsets.UTF_8);
        if (keyBytes.length < MIN_SECRET_BYTES) {
            throw new IllegalStateException(
                    "JWT_SECRET слишком короткий: нужно не менее " + MIN_SECRET_BYTES + " байт");
        }
        this.signKey = Keys.hmacShaKeyFor(keyBytes);
    }

    public String generateToken(String username) {
        Date now = new Date();
        return Jwts.builder()
                .subject(username)
                .claim(SCOPE_CLAIM, SCOPE_SESSION)
                .issuedAt(now)
                .expiration(new Date(now.getTime() + SESSION_TOKEN_TTL_MILLIS))
                .signWith(signKey)
                .compact();
    }

    // Токен сайта (cookie). Токен расширения (scope=extension) здесь не принимается:
    // он долгоживущий и предназначен только для заголовка Authorization на /api/downloads.
    public String extractUsername(String token) {
        Claims claims = extractAllClaims(token);
        String scope = claims.get(SCOPE_CLAIM, String.class);
        if (SCOPE_EXTENSION.equals(scope)) {
            throw new IllegalArgumentException("Токен расширения не подходит для авторизации на сайте");
        }
        if (scope != null && !SCOPE_SESSION.equals(scope)) {
            throw new IllegalArgumentException("Неизвестный тип токена");
        }
        String subject = claims.getSubject();
        if (subject == null || subject.isBlank()) {
            throw new IllegalArgumentException("Токен не содержит пользователя");
        }
        return subject;
    }

    // Долгоживущий токен для браузерного расширения: принимается только в
    // заголовке Authorization как Bearer-токен и только на /api/downloads и
    // /api/extension/verify (см. JwtAuthFilter).
    public String generateExtensionToken(String username) {
        Date now = new Date();
        return Jwts.builder()
                .subject(username)
                .claim(SCOPE_CLAIM, SCOPE_EXTENSION)
                .issuedAt(now)
                .expiration(new Date(now.getTime() + EXTENSION_TOKEN_TTL_MILLIS))
                .signWith(signKey)
                .compact();
    }

    public String extractExtensionUsername(String token) {
        Claims claims = extractAllClaims(token);
        if (!SCOPE_EXTENSION.equals(claims.get(SCOPE_CLAIM, String.class))) {
            throw new IllegalArgumentException("Токен не является токеном расширения");
        }
        String subject = claims.getSubject();
        if (subject == null || subject.isBlank()) {
            throw new IllegalArgumentException("Токен не содержит пользователя");
        }
        return subject;
    }

    private Claims extractAllClaims(String token) {
        return Jwts.parser()
                .verifyWith(signKey)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }
}
