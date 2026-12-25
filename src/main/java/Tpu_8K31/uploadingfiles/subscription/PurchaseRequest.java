package Tpu_8K31.uploadingfiles.subscription;

// Запрос на покупку/продление подписки: { "plan": "PLUS" | "PLUS_PLUS" | "PLUS_PLUS_PLUS" }.
public record PurchaseRequest(String plan) {}
