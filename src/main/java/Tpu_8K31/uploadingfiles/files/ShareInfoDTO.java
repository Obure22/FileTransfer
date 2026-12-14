package Tpu_8K31.uploadingfiles.files;

import java.time.LocalDateTime;

// Публичная информация о файле по share-токену (без имени на диске и id файла).
public record ShareInfoDTO(
        String filename,
        long size,
        boolean requiresPassword,
        Integer maxDownloads,
        long downloadCount,
        Long remainingDownloads,
        LocalDateTime expiresAt
) {
}
