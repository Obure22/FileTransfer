package Tpu_8K31.uploadingfiles.security;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.util.Map;

// Выдаёт долгоживущий токен для браузерного расширения FileTransfer.
// Доступен только авторизованному пользователю (cookie): пользователь копирует
// токен из профиля и вставляет в настройки расширения. Токен принимается только
// в заголовке Authorization: Bearer на /api/downloads.
@RestController
@RequestMapping("/api/extension")
public class ExtensionController {

    private final JwtUtil jwtUtil;

    public ExtensionController(JwtUtil jwtUtil) {
        this.jwtUtil = jwtUtil;
    }

    @GetMapping("/token")
    public Map<String, String> token(Principal principal) {
        return Map.of("token", jwtUtil.generateExtensionToken(principal.getName()));
    }
}
