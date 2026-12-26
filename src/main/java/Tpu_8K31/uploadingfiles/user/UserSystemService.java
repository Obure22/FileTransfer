package Tpu_8K31.uploadingfiles.user;

import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

@Slf4j
@Service
public class UserSystemService implements UserService {

    private static final Pattern EMAIL_PATTERN =
            Pattern.compile("^[\\w.+-]+@[\\w-]+\\.[\\w.]+$");
    private static final int MIN_PASSWORD_LENGTH = 8;
    // BCrypt использует только первые 72 байта пароля
    private static final int MAX_PASSWORD_BYTES = 72;
    private static final int MAX_EMAIL_LENGTH = 254;

    private final PasswordEncoder passwordEncoder;
    private final UserRepository userRepository;

    public UserSystemService(PasswordEncoder passwordEncoder, UserRepository userRepository) {
        this.passwordEncoder = passwordEncoder;
        this.userRepository = userRepository;
    }

    @Override
    public void userCreate(String username, String email, String password) {
        validate(username, email, password);
        String encodedPassword = passwordEncoder.encode(password);
        UserEntity user = new UserEntity(username, email, encodedPassword);
        try{
            userRepository.save(user);
        }
        catch (DataIntegrityViolationException e){
            if (userGetByName(username) != null){
                throw new UserCreationException("Логин занят");
            }
            else{
                throw new UserCreationException("Почта занята");
            }
        }
    }

    @Override
    public UserEntity userGetByName(String username) {
        return userRepository.findByUsername(username);
    }

    private void validate(String username, String email, String password) {
        if (username == null || username.isBlank() || username.length() < 3 || username.length() > 50) {
            throw new UserCreationException("Логин должен быть от 3 до 50 символов");
        }
        if (!username.matches("^[\\w.-]+$")) {
            throw new UserCreationException("Логин может содержать только буквы, цифры, точку, дефис и подчёркивание");
        }
        if (email == null || email.length() > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.matcher(email).matches()) {
            throw new UserCreationException("Некорректный адрес почты");
        }
        if (password == null || password.length() < MIN_PASSWORD_LENGTH) {
            throw new UserCreationException("Пароль должен быть не короче " + MIN_PASSWORD_LENGTH + " символов");
        }
        if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
            throw new UserCreationException("Пароль не должен превышать " + MAX_PASSWORD_BYTES + " байт");
        }
    }
}
