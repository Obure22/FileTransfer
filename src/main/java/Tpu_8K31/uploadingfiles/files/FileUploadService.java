package Tpu_8K31.uploadingfiles.files;

import org.springframework.core.io.Resource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

public interface FileUploadService {
    void fileUpload(MultipartFile file, String username, Long timeLength, String password, Integer maxDownloads);
    List<FilesListDTO> getUserFiles(String username);
    ResponseEntity<Resource> fileGet(Long fileId, String username);
    // Информация о файле в JSON (для страницы файла)
    FilesListDTO fileInfo(Long fileId, String username);
    ResponseEntity<?> fileDelete(Long fileId, String username);
    void fileRename(Long fileId, String username, String newName);
    // Изменение защиты файла: пароль и лимит скачиваний (только владелец)
    FilesListDTO fileUpdateSettings(Long fileId, String username, FileSettingsRequest request);
    // Возвращает токен публичной ссылки на файл
    String fileShare(Long fileId, String username, Long minutes);
    // Публичная информация о файле по токену ссылки
    ShareInfoDTO fileShareInfo(String token);
    // Скачивание по публичной ссылке (без авторизации); пароль обязателен, если он задан у файла
    ResponseEntity<Resource> fileGetByShareToken(String token, String password);
}
