package Tpu_8K31.uploadingfiles.vault;

import java.time.LocalDateTime;

// Публичное представление записи: пароль сюда не попадает.
public record VaultEntryDTO(
        Long id,
        String title,
        String login,
        String url,
        String notes,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {
    public static VaultEntryDTO from(VaultEntryEntity entry) {
        return new VaultEntryDTO(
                entry.getId(),
                entry.getTitle(),
                entry.getLogin(),
                entry.getUrl(),
                entry.getNotes(),
                entry.getCreatedAt(),
                entry.getUpdatedAt()
        );
    }
}
