package Tpu_8K31.uploadingfiles.security;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@Slf4j
@RequestMapping("/api")
@RestController
public class AuthController {
    private final AuthService authService;
    private final boolean cookieSecure;

    public AuthController(AuthService authService,
                          @Value("${security.cookie.secure:false}") boolean cookieSecure) {
        this.authService = authService;
        this.cookieSecure = cookieSecure;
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
                .secure(cookieSecure) // true при работе по HTTPS (COOKIE_SECURE=true)
                .path("/")
                .maxAge(0)
                .sameSite("Strict")
                .build();
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, clearCookie.toString())
                .body("Выход выполнен");
    }
}
