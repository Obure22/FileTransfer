package Tpu_8K31.uploadingfiles.security;


import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Date;


@Component
public class JwtUtil {
    // Срок жизни токена браузерного расширения — 1 год
    private static final long EXTENSION_TOKEN_TTL_MILLIS = 1000L * 60 * 60 * 24 * 365;
    private static final String EXTENSION_SCOPE = "extension";

    private static final String SECRET_KEY =
            System.getenv("JWT_SECRET") != null
                    ? System.getenv("JWT_SECRET")
                    : "dev-only-secret-key-change-me-at-least-32-bytes!";

    public String generateToken(String username) {
        return Jwts.builder()
                .claims()
                .subject(username)
                .issuedAt(new Date())
                .expiration(
                        new Date(System.currentTimeMillis() + 1000 * 60 * 60)
                )
                .and()
                .signWith(getSignKey())
                .compact();
    }

    private SecretKey getSignKey() {
        return Keys.hmacShaKeyFor(SECRET_KEY.getBytes(StandardCharsets.UTF_8));
    }

    public String extractUsername(String token) {
        return extractAllClaims(token).getSubject();
    }

    // Долгоживущий токен для браузерного расширения: принимается только в
    // заголовке Authorization: Bearer и только на /api/downloads (см. JwtAuthFilter).
    public String generateExtensionToken(String username) {
        Date now = new Date();
        return Jwts.builder()
                .subject(username)
                .claim("scope", EXTENSION_SCOPE)
                .issuedAt(now)
                .expiration(new Date(now.getTime() + EXTENSION_TOKEN_TTL_MILLIS))
                .signWith(getSignKey())
                .compact();
    }

    public String extractExtensionUsername(String token) {
        Claims claims = extractAllClaims(token);
        if (!EXTENSION_SCOPE.equals(claims.get("scope", String.class))) {
            throw new IllegalArgumentException("Токен не является токеном расширения");
        }
        return claims.getSubject();
    }

    private Claims extractAllClaims(String token) {
        return Jwts.parser()
                .verifyWith(getSignKey())
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }
}
