package Tpu_8K31.uploadingfiles.subscription;

// Ошибка лимитов подписки: файл больше тарифа, исчерпан лимит количества файлов,
// неизвестный тариф и т. п. Возвращается клиенту как 400 с текстом сообщения.
public class SubscriptionException extends RuntimeException {
    public SubscriptionException(String message) {
        super(message);
    }
}
