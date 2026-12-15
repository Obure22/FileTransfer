package Tpu_8K31.uploadingfiles.files;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;
import java.util.UUID;

// Публичная ссылка на файл: по токену можно скачать файл без входа в аккаунт,
// пока не истёк срок ссылки
@Entity
@Getter
@Setter
@Table(name = "shares")
public class ShareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private String token;

    // Владелец файла (денормализовано): колонка распределения при шардировании Citus.
    // Ссылки лежат на том же шарде, что и файл, поэтому файл и его ссылки всегда
    // обрабатываются одним worker-узлом. Заполняется из file.owner при создании.
    @Column(name = "owner_id", updatable = false)
    private Long ownerId;

    // Ссылка всегда указывает на конкретный файл
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "file_id", nullable = false)
    private FileEntity file;

    private LocalDateTime createdAt = LocalDateTime.now();
    private LocalDateTime expiresAt;

    public ShareEntity() {}

    public ShareEntity(FileEntity file, Long minutes) {
        this.token = UUID.randomUUID().toString();
        this.file = file;
        this.ownerId = file.getOwner() != null ? file.getOwner().getId() : null;
        this.expiresAt = LocalDateTime.now().plusMinutes(minutes);
    }

    public boolean isExpired() {
        return expiresAt != null && expiresAt.isBefore(LocalDateTime.now());
    }
}
