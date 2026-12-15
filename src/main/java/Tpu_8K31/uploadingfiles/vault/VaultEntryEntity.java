package Tpu_8K31.uploadingfiles.vault;

import Tpu_8K31.uploadingfiles.user.UserEntity;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

// Запись менеджера паролей. Сам пароль хранится только в зашифрованном виде.
@Entity
@Getter
@Setter
@Table(name = "vault_entries", indexes = {
        @Index(name = "idx_vault_entries_owner", columnList = "owner_id")
})
public class VaultEntryEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "owner_id", nullable = false, updatable = false)
    private UserEntity owner;

    @Column(nullable = false, length = 200)
    private String title;

    @Column(name = "login_value", length = 500)
    private String login;

    @Column(name = "password_encrypted", nullable = false, length = 2048)
    private String passwordEncrypted;

    @Column(length = 2048)
    private String url;

    @Column(length = 4000)
    private String notes;

    private LocalDateTime createdAt = LocalDateTime.now();
    private LocalDateTime updatedAt = LocalDateTime.now();
}
