package Tpu_8K31.uploadingfiles.vault;

import Tpu_8K31.uploadingfiles.user.UserEntity;
import Tpu_8K31.uploadingfiles.user.UserRepository;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;

@Service
public class VaultService {

    static final int MAX_TITLE_LENGTH = 200;
    static final int MAX_LOGIN_LENGTH = 500;
    static final int MAX_PASSWORD_LENGTH = 1024;
    static final int MAX_URL_LENGTH = 2048;
    static final int MAX_NOTES_LENGTH = 4000;

    private final VaultEntryRepository vaultRepository;
    private final UserRepository userRepository;
    private final VaultCrypto vaultCrypto;

    public VaultService(
            VaultEntryRepository vaultRepository,
            UserRepository userRepository,
            VaultCrypto vaultCrypto
    ) {
        this.vaultRepository = vaultRepository;
        this.userRepository = userRepository;
        this.vaultCrypto = vaultCrypto;
    }

    @Transactional(readOnly = true)
    public List<VaultEntryDTO> list(String username) {
        UserEntity user = userRepository.findByUsername(username);
        if (user == null) {
            return List.of();
        }
        return vaultRepository.findByOwnerIdOrderByUpdatedAtDescIdDesc(user.getId()).stream()
                .map(VaultEntryDTO::from)
                .toList();
    }

    @Transactional
    public VaultEntryDTO create(String username, VaultEntryRequest request) {
        if (request == null) {
            throw new VaultException("Пустой запрос");
        }
        UserEntity user = userRepository.findByUsername(username);
        if (user == null) {
            throw new VaultException("Пользователь не найден");
        }
        if (request.password() == null || request.password().isEmpty()) {
            throw new VaultException("Укажите пароль");
        }
        if (request.password().isBlank()) {
            throw new VaultException("Пароль не может состоять только из пробелов");
        }

        VaultEntryEntity entry = new VaultEntryEntity();
        entry.setOwner(user);
        applyFields(entry, request, true);

        LocalDateTime now = LocalDateTime.now();
        entry.setCreatedAt(now);
        entry.setUpdatedAt(now);
        return VaultEntryDTO.from(vaultRepository.save(entry));
    }

    @Transactional
    public VaultEntryDTO update(String username, Long entryId, VaultEntryRequest request) {
        if (request == null) {
            throw new VaultException("Пустой запрос");
        }
        VaultEntryEntity entry = requireOwned(entryId, username);
        boolean changePassword = request.password() != null && !request.password().isEmpty();
        if (changePassword && request.password().isBlank()) {
            throw new VaultException("Пароль не может состоять только из пробелов");
        }
        applyFields(entry, request, changePassword);
        entry.setUpdatedAt(LocalDateTime.now());
        return VaultEntryDTO.from(vaultRepository.save(entry));
    }

    // Возвращает расшифрованный пароль. Доступно только владельцу записи.
    @Transactional(readOnly = true)
    public String revealPassword(String username, Long entryId) {
        VaultEntryEntity entry = requireOwned(entryId, username);
        return vaultCrypto.decrypt(entry.getPasswordEncrypted());
    }

    @Transactional
    public void delete(String username, Long entryId) {
        VaultEntryEntity entry = requireOwned(entryId, username);
        vaultRepository.delete(entry);
    }

    private VaultEntryEntity requireOwned(Long entryId, String username) {
        VaultEntryEntity entry = vaultRepository.findById(entryId)
                .orElseThrow(() -> new VaultException("Запись не найдена"));
        if (entry.getOwner() == null || !entry.getOwner().getUsername().equals(username)) {
            throw new AccessDeniedException("Нет доступа к этой записи");
        }
        return entry;
    }

    private void applyFields(VaultEntryEntity entry, VaultEntryRequest request, boolean updatePassword) {
        String title = request.title() == null ? "" : request.title().trim();
        if (title.isEmpty()) {
            throw new VaultException("Укажите название (например, название сервиса)");
        }
        if (title.length() > MAX_TITLE_LENGTH) {
            throw new VaultException("Название не должно превышать " + MAX_TITLE_LENGTH + " символов");
        }

        String login = normalizeOptional(request.login(), MAX_LOGIN_LENGTH, "Логин");
        String url = normalizeOptional(request.url(), MAX_URL_LENGTH, "Адрес сайта");
        String notes = normalizeOptional(request.notes(), MAX_NOTES_LENGTH, "Заметка");

        if (updatePassword) {
            String password = request.password();
            if (password.length() > MAX_PASSWORD_LENGTH) {
                throw new VaultException("Пароль не должен превышать " + MAX_PASSWORD_LENGTH + " символов");
            }
            entry.setPasswordEncrypted(vaultCrypto.encrypt(password));
        }

        entry.setTitle(title);
        entry.setLogin(login);
        entry.setUrl(url);
        entry.setNotes(notes);
    }

    private String normalizeOptional(String value, int maxLength, String fieldName) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        if (trimmed.length() > maxLength) {
            throw new VaultException(fieldName + ": не более " + maxLength + " символов");
        }
        return trimmed;
    }
}
