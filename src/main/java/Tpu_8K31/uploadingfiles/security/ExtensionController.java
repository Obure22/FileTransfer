package Tpu_8K31.uploadingfiles.security;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import Tpu_8K31.uploadingfiles.user.UserService;

import java.security.Principal;
import java.util.Map;

// Выдаёт и проверяет долгоживущий токен для браузерного расширения FileTransfer.
// Токен выдаётся только авторизованному пользователю (cookie): пользователь копирует
// его из профиля и вставляет в расширение. Токен принимается только в заголовке
// Authorization как Bearer-токен и только на /api/downloads и /api/extension/verify.
@RestController
@RequestMapping("/api/extension")
public class ExtensionController {

    private final JwtUtil jwtUtil;
    private final UserService userService;

    public ExtensionController(JwtUtil jwtUtil, UserService userService) {
        this.jwtUtil = jwtUtil;
        this.userService = userService;
    }

    @GetMapping("/token")
    public Map<String, String> token(Principal principal) {
        return Map.of("token", jwtUtil.generateExtensionToken(principal.getName()));
    }

    // Проверка токена расширения: cookie и обычные токены сайта не учитываются.
    @GetMapping("/verify")
    public ResponseEntity<Map<String, String>> verify(
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization
    ) {
        if (authorization == null || !authorization.regionMatches(true, 0, "Bearer ", 0, 7)) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        String token = authorization.substring(7).trim();
        if (token.isEmpty()) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        try {
            String username = jwtUtil.extractExtensionUsername(token);
            if (username == null || username.isBlank() || userService.userGetByName(username) == null) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
            }
            return ResponseEntity.ok(Map.of("username", username));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
    }
}
