package Tpu_8K31.uploadingfiles.downloads;

// Тело callback-запроса от сервиса downloader.
public record DownloadStatusPayload(
        String status,
        Long downloadedBytes,
        Long totalBytes,
        String uniqueFileName,
        String filename,
        Long size,
        String error
) {
}
