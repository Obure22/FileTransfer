package Tpu_8K31.uploadingfiles.vault;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;

// Шифрование паролей пользователей: AES-256-GCM со случайным IV на каждую запись.
// Ключ берётся из VAULT_KEY (если задан), иначе выводится из JWT_SECRET.
// В БД хранится только base64(iv + ciphertext + auth tag), открытый пароль не сохраняется.
@Component
public class VaultCrypto {

    private static final int IV_LENGTH = 12;
    private static final int TAG_BITS = 128;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final SecretKeySpec key;

    public VaultCrypto(
            @Value("${vault.key:}") String vaultKey,
            @Value("${vault.fallback-secret:}") String fallbackSecret
    ) {
        this.key = new SecretKeySpec(deriveKey(vaultKey, fallbackSecret), "AES");
    }

    private static byte[] deriveKey(String vaultKey, String fallbackSecret) {
        try {
            String raw = vaultKey == null ? "" : vaultKey.trim();
            if (!raw.isEmpty()) {
                // Если ключ задан как Base64 из 32 байт — используем его напрямую.
                try {
                    byte[] decoded = Base64.getDecoder().decode(raw);
                    if (decoded.length == 32) {
                        return decoded;
                    }
                } catch (IllegalArgumentException ignored) {
                    // не Base64 — выведем ключ из строки
                }
                return MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8));
            }
            String fallback = fallbackSecret == null ? "" : fallbackSecret;
            if (fallback.isEmpty()) {
                throw new IllegalStateException("Не задан ключ шифрования паролей (VAULT_KEY или JWT_SECRET)");
            }
            return MessageDigest.getInstance("SHA-256")
                    .digest(("filetransfer-vault:" + fallback).getBytes(StandardCharsets.UTF_8));
        } catch (IllegalStateException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalStateException("Не удалось инициализировать шифрование хранилища паролей", e);
        }
    }

    public String encrypt(String plaintext) {
        if (plaintext == null || plaintext.isEmpty()) {
            throw new VaultException("Пароль не может быть пустым");
        }
        try {
            byte[] iv = new byte[IV_LENGTH];
            RANDOM.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            byte[] ciphertext = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            byte[] combined = ByteBuffer.allocate(iv.length + ciphertext.length)
                    .put(iv)
                    .put(ciphertext)
                    .array();
            return Base64.getEncoder().encodeToString(combined);
        } catch (Exception e) {
            throw new IllegalStateException("Не удалось зашифровать пароль", e);
        }
    }

    public String decrypt(String stored) {
        if (stored == null || stored.isBlank()) {
            throw new VaultException("Пароль не найден");
        }
        try {
            byte[] combined = Base64.getDecoder().decode(stored);
            if (combined.length <= IV_LENGTH) {
                throw new VaultException("Повреждённые данные пароля");
            }
            byte[] iv = new byte[IV_LENGTH];
            System.arraycopy(combined, 0, iv, 0, IV_LENGTH);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            byte[] plain = cipher.doFinal(combined, IV_LENGTH, combined.length - IV_LENGTH);
            return new String(plain, StandardCharsets.UTF_8);
        } catch (VaultException e) {
            throw e;
        } catch (Exception e) {
            throw new VaultException("Не удалось расшифровать пароль: проверьте ключ шифрования (VAULT_KEY / JWT_SECRET)");
        }
    }
}
