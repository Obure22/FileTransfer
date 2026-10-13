package Tpu_8K31.uploadingfiles.security;

import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@Slf4j
@RequestMapping("/api")
@RestController
public class AuthController {
    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @PostMapping("/login")
    public ResponseEntity<?> checkUser(@RequestParam("username") String username, @RequestParam("password") String password) {
        ResponseCookie authСookie = authService.checkPassword(username,password);
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE,authСookie.toString())
                .body("Вход выполнен");
    }

    // Выход: очищаем cookie с токеном
    @PostMapping("/logout")
    public ResponseEntity<?> logout() {
        ResponseCookie clearCookie = ResponseCookie.from("token", "")
                .httpOnly(true)
                .secure(false)        // ПОМЕНЯТЬ ПРИ ДЕПЛОЕ НА HTTPS
                .path("/")
                .maxAge(0)
                .sameSite("Strict")
                .build();
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, clearCookie.toString())
                .body("Выход выполнен");
    }
}
