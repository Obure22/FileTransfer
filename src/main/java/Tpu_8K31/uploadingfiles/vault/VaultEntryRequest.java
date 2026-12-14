package Tpu_8K31.uploadingfiles.vault;

// Запрос на создание/обновление записи. При обновлении пустой password означает «не менять».
public record VaultEntryRequest(
        String title,
        String login,
        String password,
        String url,
        String notes
) {
}
