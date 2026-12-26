package Tpu_8K31.uploadingfiles.files;

import Tpu_8K31.uploadingfiles.user.UserEntity;
import com.fasterxml.jackson.annotation.JsonBackReference;
import jakarta.persistence.*;
import java.time.LocalDateTime;
import lombok.Getter;
import lombok.Setter;

@Entity
@Setter
@Getter
@Table(name = "files")
public class FileEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private String filename;

    private String uniqueFileName;
    private String url;
    private long size;
    private LocalDateTime uploadTime = LocalDateTime.now();

    private Long uploadTimeLength; // в минутах
    private LocalDateTime deleteAt;

    // Защита файла: пароль для скачивания по публичной ссылке (BCrypt-хеш)
    // и лимит скачиваний по публичным ссылкам.
    @Column(name = "password_hash", length = 100)
    private String passwordHash;

    @Column(name = "max_downloads")
    private Integer maxDownloads;

    @Column(name = "download_count")
    private Long downloadCount = 0L;

    // Сколько байт файл реально занимает на диске после собственного сжатия FTC1
    // (size остаётся исходным размером файла). null — старые файлы без данных о сжатии.
    @Column(name = "stored_size")
    private Long storedSize;

    // Каждый файл имеет владельца
    @JsonBackReference
    @ManyToOne(fetch = FetchType.LAZY)
    // owner_id — колонка распределения Citus: владелец файла никогда не меняется,
    // поэтому Hibernate не должен включать owner_id в UPDATE
    @JoinColumn(name = "owner_id", nullable = false, updatable = false) // колонка в таблице files
    private UserEntity owner;

    public FileEntity() {}

    public FileEntity(String filename,String uniqueFileName, String url, long size, Long uploadTimeLength) {
        this.filename = filename;
        this.uniqueFileName = uniqueFileName;
        this.url = url;
        this.size = size;
        this.uploadTimeLength = uploadTimeLength;
    }

    public boolean hasPassword() {
        return passwordHash != null && !passwordHash.isEmpty();
    }

    // downloadCount может быть null у файлов, созданных до появления счётчика
    public long downloadCountValue() {
        return downloadCount == null ? 0L : downloadCount;
    }
}
