package Tpu_8K31.uploadingfiles.subscription;

import java.util.Locale;

// Тарифы подписки и их лимиты. Единый источник правды для backend и UI (UI получает через API).
// Тариф FREE — бесплатный, с лимитом трафика 10 ГБ в месяц; после исчерпания скорость падает.
public enum SubscriptionPlan {
    FREE("FREE", "Без подписки", 0, 100L * 1024 * 1024, 10, 10L * 1024 * 1024 * 1024),
    PLUS("PLUS", "Transfer+", 199, 500L * 1024 * 1024, 50, 50L * 1024 * 1024 * 1024),
    PLUS_PLUS("PLUS_PLUS", "Transfer++", 399, 1024L * 1024 * 1024, 200, 150L * 1024 * 1024 * 1024),
    PLUS_PLUS_PLUS("PLUS_PLUS_PLUS", "Transfer+++", 799, 2048L * 1024 * 1024, 1000, 500L * 1024 * 1024 * 1024);

    private final String id;
    private final String displayName;
    private final int priceRubPerMonth;
    private final long maxFileSizeBytes;
    private final int maxFiles;
    private final long trafficQuotaBytes;

    SubscriptionPlan(String id, String displayName, int priceRubPerMonth,
                     long maxFileSizeBytes, int maxFiles, long trafficQuotaBytes) {
        this.id = id;
        this.displayName = displayName;
        this.priceRubPerMonth = priceRubPerMonth;
        this.maxFileSizeBytes = maxFileSizeBytes;
        this.maxFiles = maxFiles;
        this.trafficQuotaBytes = trafficQuotaBytes;
    }

    public String getId() {
        return id;
    }

    public String getDisplayName() {
        return displayName;
    }

    public int getPriceRubPerMonth() {
        return priceRubPerMonth;
    }

    public long getMaxFileSizeBytes() {
        return maxFileSizeBytes;
    }

    public int getMaxFiles() {
        return maxFiles;
    }

    public long getTrafficQuotaBytes() {
        return trafficQuotaBytes;
    }

    public boolean isPaid() {
        return this != FREE;
    }

    public static SubscriptionPlan fromId(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return SubscriptionPlan.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
