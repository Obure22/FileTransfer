package Tpu_8K31.uploadingfiles.files;

import org.springframework.core.io.Resource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

public interface FileUploadService {
    void  fileUpload(MultipartFile file, String username, Long timeLength);
    List<FilesListDTO> getUserFiles(String username);
    ResponseEntity<Resource> fileGet(Long fileId, String username);
    // Информация о файле в JSON (для страницы файла)
    FilesListDTO fileInfo(Long fileId, String username);
    ResponseEntity<?> fileDelete(Long fileId, String username);
    void fileRename(Long fileId, String username, String newName);
    // Возвращает токен публичной ссылки на файл
    String fileShare(Long fileId, String username, Long minutes);
    // Скачивание по публичной ссылке (без авторизации)
    ResponseEntity<Resource> fileGetByShareToken(String token);
}
