package Tpu_8K31.uploadingfiles.security;


import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import lombok.extern.slf4j.Slf4j;

import java.io.IOException;
import java.util.Collections;

@Slf4j
@Component
public class JwtAuthFilter extends OncePerRequestFilter {

    private final JwtUtil jwtUtil;

    public JwtAuthFilter(JwtUtil jwtUtil) {
        this.jwtUtil = jwtUtil;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {

        String uri = request.getRequestURI();
        String authHeader = request.getHeader("Authorization");
        boolean bearerPresent = authHeader != null && authHeader.regionMatches(true, 0, "Bearer ", 0, 7);
        boolean extensionApi = uri != null && (
                uri.equals("/api/downloads")
                        || uri.startsWith("/api/downloads/")
                        || uri.equals("/api/extension/verify")
        );

        // API браузерного расширения авторизуется только долгоживущим Bearer-токеном
        // (выдаётся в профиле). Cookie-сессия сайта не должна подменять проверку токена
        // расширения и не должна давать доступ при недействительном токене.
        if (bearerPresent && extensionApi) {
            String bearer = authHeader.substring(7).trim();
            if (!bearer.isEmpty()) {
                try {
                    String username = jwtUtil.extractExtensionUsername(bearer);
                    UsernamePasswordAuthenticationToken auth =
                            new UsernamePasswordAuthenticationToken(
                                    username,
                                    null,
                                    Collections.emptyList()
                            );
                    SecurityContextHolder.getContext().setAuthentication(auth);
                } catch (Exception e) {
                    log.warn("Ошибка валидации токена расширения: {}", e.getMessage());
                }
            }
            filterChain.doFilter(request, response);
            return;
        }

        String token = null;
        if (request.getCookies() != null) {
            for (Cookie cookie : request.getCookies()) {
                if ("token".equals(cookie.getName())) {
                    token = cookie.getValue();
                    break;
                }
            }
        }

        if (token != null && !token.isEmpty()){
            try {
                String username = jwtUtil.extractUsername(token);

                UsernamePasswordAuthenticationToken auth =
                        new UsernamePasswordAuthenticationToken(
                                username,
                                null,
                                Collections.emptyList()
                        );
                SecurityContextHolder.getContext().setAuthentication(auth);
            } catch (Exception e){
                log.warn("Ошибка валидации токена: {}", e.getMessage());
            }

        }
        filterChain.doFilter(request, response);
    }
}