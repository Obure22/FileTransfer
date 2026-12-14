package Tpu_8K31.uploadingfiles.files;

// Настройки доступа к файлу (только владелец).
// password — новый пароль (пустой/отсутствует — оставить прежний),
// removePassword = true — снять пароль,
// maxDownloads — лимит скачиваний по публичным ссылкам (null — без ограничений),
// resetDownloadCount = true — обнулить счётчик скачиваний.
public record FileSettingsRequest(
        String password,
        Boolean removePassword,
        Integer maxDownloads,
        Boolean resetDownloadCount
) {
}
