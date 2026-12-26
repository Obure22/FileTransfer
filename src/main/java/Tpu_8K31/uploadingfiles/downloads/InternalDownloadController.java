package Tpu_8K31.uploadingfiles.downloads;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;

// Внутренний эндпоинт для callback-запросов от сервиса downloader.
// Доступ защищён общим секретом X-Internal-Token (переменная DOWNLOADER_TOKEN).
@RestController
@RequestMapping("/api/internal/downloads")
public class InternalDownloadController {

    private final DownloadService downloadService;
    private final byte[] internalTokenHash;

    public InternalDownloadController(
            DownloadService downloadService,
            @Value("${downloader.token:}") String internalToken
    ) {
        this.downloadService = downloadService;
        this.internalTokenHash = internalToken == null || internalToken.isEmpty()
                ? null
                : sha256(internalToken.getBytes(StandardCharsets.UTF_8));
    }

    @PostMapping("/{taskId}/status")
    public ResponseEntity<Map<String, Object>> status(
            @PathVariable Long taskId,
            @RequestHeader(value = "X-Internal-Token", required = false) String token,
            @RequestBody DownloadStatusPayload payload
    ) {
        // Сравниваем SHA-256 обоих токенов: MessageDigest.isEqual работает за
        // постоянное время только на одинаковых по длине массивах.
        boolean authorized = internalTokenHash != null
                && token != null
                && !token.isEmpty()
                && MessageDigest.isEqual(internalTokenHash, sha256(token.getBytes(StandardCharsets.UTF_8)));
        if (!authorized) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("ok", false, "error", "unauthorized"));
        }
        try {
            return switch (downloadService.handleStatus(taskId, payload)) {
                case OK -> ResponseEntity.ok(Map.of("ok", true));
                case NOT_FOUND -> ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("ok", false));
                case CONFLICT -> ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("ok", false));
                case BAD_REQUEST -> ResponseEntity.badRequest().body(Map.of("ok", false));
            };
        } catch (ObjectOptimisticLockingFailureException e) {
            // Гонка: пока шёл callback, задачу удалили (пользователь отменил/удалил загрузку).
            // Для downloader это устаревшее событие — как будто задача уже не найдена.
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("ok", false));
        }
    }

    private static byte[] sha256(byte[] value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value);
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 недоступен", e);
        }
    }
}
