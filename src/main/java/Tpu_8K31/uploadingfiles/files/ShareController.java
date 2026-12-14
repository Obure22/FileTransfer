package Tpu_8K31.uploadingfiles.files;

import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.Resource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

// Публичные ссылки на скачивание: доступ без авторизации по токену из URL.
// Если у файла задан пароль, его нужно передать в теле POST-запроса на скачивание.
@Slf4j
@RestController
@RequestMapping("/api/share")
public class ShareController {

    private final FileUploadService fileUploadService;

    public ShareController(FileUploadService fileUploadService) {
        this.fileUploadService = fileUploadService;
    }

    // Информация о файле по ссылке: имя, размер, нужен ли пароль, остаток скачиваний
    @GetMapping("/{token}/info")
    public ShareInfoDTO getInfo(@PathVariable String token) {
        return fileUploadService.fileShareInfo(token);
    }

    // Скачивание по публичной ссылке: JSON {password} (пароль нужен, если задан у файла)
    @PostMapping("/{token}/download")
    public ResponseEntity<Resource> download(
            @PathVariable String token,
            @RequestBody(required = false) ShareDownloadRequest request
    ) {
        String password = request == null ? null : request.password();
        return fileUploadService.fileGetByShareToken(token, password);
    }

    // Совместимость со старыми ссылками: работает только для файлов без пароля
    @GetMapping("/{token}")
    public ResponseEntity<Resource> getByToken(@PathVariable String token) {
        return fileUploadService.fileGetByShareToken(token, null);
    }
}
