package Tpu_8K31.uploadingfiles.subscription;

// Описание тарифа для страницы подписок в личном кабинете.
public record SubscriptionPlanDTO(
        String id,
        String name,
        int priceRubPerMonth,
        long maxFileSizeBytes,
        int maxFiles,
        long trafficQuotaBytes,
        long slowSpeedBytesPerSecond
) {
    public static SubscriptionPlanDTO from(SubscriptionPlan plan) {
        return new SubscriptionPlanDTO(
                plan.getId(),
                plan.getDisplayName(),
                plan.getPriceRubPerMonth(),
                plan.getMaxFileSizeBytes(),
                plan.getMaxFiles(),
                plan.getTrafficQuotaBytes(),
                SubscriptionService.SLOW_SPEED_BYTES_PER_SECOND
        );
    }
}
