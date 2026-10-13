package Tpu_8K31.uploadingfiles.user;

import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;

@Slf4j
@RestController
@RequestMapping("/api/users")
public class UserController {

    private final UserService userService;

    public UserController(UserService userService) {
        this.userService = userService;
    }

    // Создать нового пользователя
    @PostMapping("/register")
    public ResponseEntity<String> createUser(@RequestParam String username, @RequestParam String email, @RequestParam String password) {
        userService.userCreate(username,email,password);
        return ResponseEntity.ok().body("Регистрация успешна");
    }

    // Данные текущего пользователя (без пароля)
    @GetMapping("/me")
    public UserDTO getCurrentUser(Principal principal) {
        return UserDTO.fromEntity(userService.userGetByName(principal.getName()));
    }
}