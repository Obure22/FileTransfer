package Tpu_8K31.uploadingfiles.files;

import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.Resource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

// Публичные ссылки на скачивание: доступ без авторизации по токену из URL
@Slf4j
@RestController
@RequestMapping("/api/share")
public class ShareController {

    private final FileUploadService fileUploadService;

    public ShareController(FileUploadService fileUploadService) {
        this.fileUploadService = fileUploadService;
    }

    @GetMapping("/{token}")
    public ResponseEntity<Resource> getByToken(@PathVariable String token) {
        return fileUploadService.fileGetByShareToken(token);
    }
}
