package Tpu_8K31.uploadingfiles.security;

import Tpu_8K31.uploadingfiles.user.UserEntity;
import Tpu_8K31.uploadingfiles.user.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseCookie;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class FileSystemAuthServiceTest {

    private static final String SECRET = "unit-test-secret-key-0123456789-abcdefghijklmnopqrstuvwxyz";

    private final PasswordEncoder encoder = new BCryptPasswordEncoder(4);
    private final JwtUtil jwtUtil = new JwtUtil(SECRET);

    private UserRepository userRepository;
    private FileSystemAuthService service;

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        service = new FileSystemAuthService(encoder, userRepository, jwtUtil, false);
    }

    private UserEntity user(String username, String rawPassword) {
        return new UserEntity(username, username + "@example.com", encoder.encode(rawPassword));
    }

    @Test
    void unknownUserAndWrongPasswordGiveSameError() {
        when(userRepository.findByUsername("alice")).thenReturn(user("alice", "correct-password"));
        when(userRepository.findByUsername("nobody")).thenReturn(null);

        LoginException unknown = assertThrows(LoginException.class,
                () -> service.checkPassword("nobody", "correct-password"));
        LoginException wrong = assertThrows(LoginException.class,
                () -> service.checkPassword("alice", "wrong-password"));

        assertEquals("Неверный логин или пароль", unknown.getMessage());
        assertEquals(unknown.getMessage(), wrong.getMessage());
    }

    @Test
    void successfulLoginSetsHttpOnlyStrictCookieWithSessionToken() {
        when(userRepository.findByUsername("alice")).thenReturn(user("alice", "correct-password"));

        ResponseCookie cookie = service.checkPassword("alice", "correct-password");

        assertEquals("token", cookie.getName());
        assertTrue(cookie.isHttpOnly());
        assertFalse(cookie.isSecure());
        assertEquals("Strict", cookie.getSameSite());
        assertEquals(3600, cookie.getMaxAge().getSeconds());
        assertEquals("alice", jwtUtil.extractUsername(cookie.getValue()));
    }

    @Test
    void secureCookieFlagIsConfigurable() {
        when(userRepository.findByUsername("alice")).thenReturn(user("alice", "correct-password"));
        FileSystemAuthService secureService =
                new FileSystemAuthService(encoder, userRepository, jwtUtil, true);

        ResponseCookie cookie = secureService.checkPassword("alice", "correct-password");

        assertTrue(cookie.isSecure());
    }

    @Test
    void passwordLongerThanBcryptLimitIsRejectedWithGenericError() {
        String longPassword = "a".repeat(73);

        LoginException e = assertThrows(LoginException.class,
                () -> service.checkPassword("alice", longPassword));

        assertEquals("Неверный логин или пароль", e.getMessage());
    }
}
