package Tpu_8K31.uploadingfiles.subscription;

import java.time.LocalDateTime;

// Текущее состояние подписки пользователя: тариф, лимиты и израсходованный за сутки трафик.
// Используется в шапке (полоска трафика) и в личном кабинете.
public record SubscriptionInfoDTO(
        String plan,
        String planName,
        LocalDateTime expiresAt,
        int priceRubPerMonth,
        long maxFileSizeBytes,
        int maxFiles,
        long trafficQuotaBytes,
        long trafficUsedBytes,
        long trafficRemainingBytes,
        String trafficPeriod,
        LocalDateTime trafficResetAt,
        boolean throttled,
        long slowSpeedBytesPerSecond,
        long fileCount
) {}
