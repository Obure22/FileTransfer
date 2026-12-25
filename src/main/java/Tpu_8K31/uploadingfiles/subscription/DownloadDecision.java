package Tpu_8K31.uploadingfiles.subscription;

// Результат регистрации скачивания: нужно ли ограничивать скорость и как изменился трафик.
public record DownloadDecision(
        boolean throttled,
        long usedBeforeBytes,
        long usedAfterBytes,
        long quotaBytes,
        String planId
) {}
