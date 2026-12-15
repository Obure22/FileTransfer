package Tpu_8K31.uploadingfiles.downloads;

import Tpu_8K31.uploadingfiles.user.UserEntity;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

// Задача фонового скачивания файла по ссылке.
// Само скачивание выполняет отдельный сервис (контейнер downloader),
// backend хранит статус и по завершении создаёт обычный FileEntity владельца.
@Entity
@Getter
@Setter
@Table(name = "download_tasks", indexes = {
        @Index(name = "idx_download_tasks_owner", columnList = "owner_id"),
        @Index(name = "idx_download_tasks_status", columnList = "status")
})
public class DownloadTaskEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "owner_id", nullable = false, updatable = false)
    private UserEntity owner;

    @Column(nullable = false, length = 2048)
    private String sourceUrl;

    // Срок хранения итогового файла в минутах
    @Column(nullable = false)
    private Long timeLength;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private DownloadTaskStatus status = DownloadTaskStatus.QUEUED;

    // Идентификатор задачи в сервисе downloader
    private String jobId;

    // Имя итогового файла, которое увидит пользователь
    @Column(length = 512)
    private String filename;

    private Long fileId;

    @Column(length = 1000)
    private String error;

    private long downloadedBytes;

    private Long totalBytes;

    private LocalDateTime createdAt = LocalDateTime.now();
    private LocalDateTime updatedAt = LocalDateTime.now();
}
