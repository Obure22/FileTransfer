package Tpu_8K31.uploadingfiles.user;

// Публичные данные пользователя. Пароль и файлы сюда не попадают.
public record UserDTO(Long id, String username, String email) {
    public static UserDTO fromEntity(UserEntity user) {
        return new UserDTO(user.getId(), user.getUsername(), user.getEmail());
    }
}
