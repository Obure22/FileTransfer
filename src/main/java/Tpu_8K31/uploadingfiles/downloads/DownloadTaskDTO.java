package Tpu_8K31.uploadingfiles.downloads;

import java.time.LocalDateTime;

public record DownloadTaskDTO(
        Long id,
        String url,
        Long timeLength,
        String status,
        String filename,
        Long fileId,
        String error,
        long downloadedBytes,
        Long totalBytes,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {
    public static DownloadTaskDTO from(DownloadTaskEntity task) {
        return new DownloadTaskDTO(
                task.getId(),
                task.getSourceUrl(),
                task.getTimeLength(),
                task.getStatus().name(),
                task.getFilename(),
                task.getFileId(),
                task.getError(),
                task.getDownloadedBytes(),
                task.getTotalBytes(),
                task.getCreatedAt(),
                task.getUpdatedAt()
        );
    }
}
