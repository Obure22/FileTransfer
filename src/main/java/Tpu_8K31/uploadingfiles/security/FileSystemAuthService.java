package Tpu_8K31.uploadingfiles.security;

import Tpu_8K31.uploadingfiles.user.UserEntity;
import Tpu_8K31.uploadingfiles.user.UserRepository;
import lombok.extern.slf4j.Slf4j;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;

import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;

@Slf4j
@Service
public class FileSystemAuthService implements AuthService {

    static final String INVALID_CREDENTIALS = "Неверный логин или пароль";
    // BCrypt использует только первые 72 байта пароля: более длинный ввод не принимаем,
    // чтобы не было неоднозначности и исключений в BCrypt на слишком длинной строке.
    static final int MAX_PASSWORD_BYTES = 72;

    private final PasswordEncoder passwordEncoder;
    private final UserRepository userRepository;
    private final JwtUtil jwtUtil;
    private final boolean cookieSecure;
    private final String dummyHash;

    public FileSystemAuthService(PasswordEncoder passwordEncoder, UserRepository userRepository, JwtUtil jwtUtil,
                                 @Value("${security.cookie.secure:false}") boolean cookieSecure){
        this.passwordEncoder = passwordEncoder;
        this.userRepository = userRepository;
        this.jwtUtil = jwtUtil;
        this.cookieSecure = cookieSecure;
        // Хеш-«пустышка»: проверка пароля для несуществующего пользователя занимает
        // столько же времени, сколько для существующего (нельзя определить логин по таймингу).
        this.dummyHash = passwordEncoder.encode("filetransfer-dummy-password-for-timing");
    }

    @Override
    public ResponseCookie checkPassword(String username, String password) {
        if (password == null || password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
            throw new LoginException(INVALID_CREDENTIALS);
        }
        UserEntity user = username == null ? null : userRepository.findByUsername(username);
        String hash = user == null ? dummyHash : user.getPassword();
        boolean matches = hash != null && passwordEncoder.matches(password, hash);
        // Единый текст ошибки для неверного логина и неверного пароля:
        // не даёт перечислять существующие логины.
        if (user == null || !matches) {
            throw new LoginException(INVALID_CREDENTIALS);
        }
        String jwt = jwtUtil.generateToken(user.getUsername());

        ResponseCookie jwtCookie = ResponseCookie.from("token", jwt)
                .httpOnly(true)       // JS не сможет прочитать эту куку (защита от XSS)
                .secure(cookieSecure) // true при работе по HTTPS (COOKIE_SECURE=true)
                .path("/")            // Кука доступна для всего домена
                .maxAge(60 * 60)      // Время жизни (1 час, как и у токена)
                .sameSite("Strict")   // Защита от CSRF (или "Lax")
                .build();

        return jwtCookie;
    }
}
