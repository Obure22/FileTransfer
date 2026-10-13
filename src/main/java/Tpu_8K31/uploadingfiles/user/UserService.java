package Tpu_8K31.uploadingfiles.user;

public interface UserService {
    void userCreate(String username, String email, String password);
    UserEntity userGetByName(String username);

}
