package Tpu_8K31.uploadingfiles.files;

import Tpu_8K31.uploadingfiles.storage.StorageService;
import Tpu_8K31.uploadingfiles.storage.StoredFileInfo;
import Tpu_8K31.uploadingfiles.subscription.DownloadDecision;
import Tpu_8K31.uploadingfiles.subscription.SubscriptionService;
import Tpu_8K31.uploadingfiles.subscription.ThrottledResource;
import Tpu_8K31.uploadingfiles.user.UserEntity;
import Tpu_8K31.uploadingfiles.user.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.Resource;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Service
public class FileUploadSystemService implements FileUploadService {

    static final int MIN_PASSWORD_LENGTH = 4;
    static final int MAX_PASSWORD_LENGTH = 128;
    // BCrypt использует только первые 72 байта пароля
    static final int MAX_PASSWORD_BYTES = 72;
    static final int MAX_MAX_DOWNLOADS = 1_000_000;
    static final long MAX_TIME_LENGTH_MINUTES = 525_600L; // 1 год
    static final int MAX_FILENAME_LENGTH = 200;

    // Защита от перебора пароля к публичной ссылке: не больше 10 неудачных попыток за 5 минут
    static final int MAX_FAILED_PASSWORD_ATTEMPTS = 10;
    static final long FAILED_PASSWORD_WINDOW_MILLIS = 5 * 60_000L;

    // Заголовок ответа: 1 — скорость скачивания ограничена (исчерпан лимит трафика тарифа)
    public static final String THROTTLED_HEADER = "X-Download-Throttled";

    private final UserRepository userRepository;
    private final StorageService storageService;
    private final FileRepository fileRepository;
    private final ShareRepository shareRepository;
    private final DTOMapper dtoMapper;
    private final PasswordEncoder passwordEncoder;
    private final SubscriptionService subscriptionService;
    private final Map<String, Deque<Long>> failedPasswordAttempts = new ConcurrentHashMap<>();

    public FileUploadSystemService(
            UserRepository userRepository,
            StorageService storageService,
            FileRepository fileRepository,
            ShareRepository shareRepository,
            DTOMapper dtoMapper,
            PasswordEncoder passwordEncoder,
            SubscriptionService subscriptionService
    ) {
        this.userRepository = userRepository;
        this.storageService = storageService;
        this.fileRepository = fileRepository;
        this.shareRepository = shareRepository;
        this.dtoMapper = dtoMapper;
        this.passwordEncoder = passwordEncoder;
        this.subscriptionService = subscriptionService;
    }

    @Override
    public void fileUpload(MultipartFile file, String username, Long timeLength, String password, Integer maxDownloads) {
        // Проверяем настройки защиты и срок хранения до сохранения файла на диск
        String normalizedPassword = normalizePassword(password);
        Integer normalizedMaxDownloads = normalizeMaxDownloads(maxDownloads);
        if (timeLength == null || timeLength <= 0) {
            throw new FileUploadException("Укажите срок хранения файла в минутах");
        }
        if (timeLength > MAX_TIME_LENGTH_MINUTES) {
            throw new FileUploadException("Срок хранения не может превышать " + MAX_TIME_LENGTH_MINUTES + " минут (1 год)");
        }

        // Проверяем, есть ли пользователь
        UserEntity user = userRepository.findByUsername(username);
        if (user == null) {
            throw new FileUploadException("Пользователь не найден");
        }
        // Лимиты тарифа: максимальный размер файла и количество файлов
        subscriptionService.assertCanUpload(user, file.getSize());

        // На диске храним только UUID-имя: оригинальное имя файла не участвует
        // в построении пути (защита от path traversal), оно лежит в БД
        String uniqueName = UUID.randomUUID().toString();

        // Сохраняем файл на диск в собственном сжатом формате FTC1
        StoredFileInfo stored = storageService.store(file, uniqueName);

        // Сохраняем запись в базу: size — исходный размер файла (для лимитов и трафика),
        // storedSize — сколько байт файл реально занимает на диске после сжатия.
        // Имя файла очищается от путей и управляющих символов (только для отображения
        // и Content-Disposition; на диске файл лежит под UUID-именем).
        String filename = sanitizeFilename(file.getOriginalFilename());
        if (filename == null) {
            filename = "file";
        }
        FileEntity entity = new FileEntity(filename, uniqueName, null,
                stored.originalSize(), timeLength);
        entity.setStoredSize(stored.storedSize());
        entity.setDeleteAt(entity.getUploadTime().plusMinutes(timeLength)); // в минутах
        entity.setOwner(user);
        entity.setDownloadCount(0L);
        entity.setMaxDownloads(normalizedMaxDownloads);
        if (normalizedPassword != null) {
            entity.setPasswordHash(passwordEncoder.encode(normalizedPassword));
        }
        try {
            fileRepository.save(entity);
        }
        catch(DataIntegrityViolationException e ){
            storageService.delete(uniqueName);
            throw new FileUploadException("Файл не загружен");
        }

    }

    @Transactional(readOnly = true)
    @Override
    public List<FilesListDTO> getUserFiles(String username) {
        UserEntity user = userRepository.findByUsername(username);
        if (user == null) {
            return List.of();
        }
        return user.getFiles().stream().map(dtoMapper::createDTO).toList();
    }

    @Transactional(readOnly = true)
    @Override
    public ResponseEntity<Resource> fileGet(Long fileId, String username) {
        FileEntity fileEntity = fileRepository.findById(fileId).orElseThrow(()->new FileUploadException("Такого файла нет"));
        requireOwner(fileEntity, username);
        requireNotExpired(fileEntity);
        // Учитываем скачанный трафик владельца и при исчерпании месячного лимита
        // ограничиваем скорость (отдельная транзакция по reference-таблице users)
        DownloadDecision decision = subscriptionService.registerDownload(
                fileEntity.getOwner().getId(), fileEntity.getSize());
        Resource file = storageService.loadAsResource(fileEntity.getUniqueFileName());
        if (decision.throttled()) {
            file = new ThrottledResource(file, SubscriptionService.SLOW_SPEED_BYTES_PER_SECOND);
        }
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION, contentDisposition(fileEntity.getFilename()))
                .header(THROTTLED_HEADER, decision.throttled() ? "1" : "0")
                .body(file);
    }

    @Override
    @Transactional
    public ResponseEntity<?> fileDelete(Long fileId, String username) {
        FileEntity file = fileRepository.findById(fileId).orElseThrow(()->new FileUploadException("Такого файла нет"));
        requireOwner(file, username);
        shareRepository.deleteAll(shareRepository.findByFile(file));
        fileRepository.delete(file);
        storageService.delete(file.getUniqueFileName());
        return ResponseEntity.ok().build();
    }

    private void requireOwner(FileEntity file, String username) {
        if (file.getOwner() == null || !file.getOwner().getUsername().equals(username)) {
            throw new AccessDeniedException("Нет доступа к этому файлу");
        }
    }

    @Override
    public FilesListDTO fileInfo(Long fileId, String username) {
        FileEntity file = fileRepository.findById(fileId).orElseThrow(()->new FileUploadException("Такого файла нет"));
        requireOwner(file, username);
        return dtoMapper.createDTO(file);
    }

    @Override
    public void fileRename(Long fileId, String username, String newName) {
        String filename = sanitizeFilename(newName);
        if (filename == null) {
            throw new FileUploadException("Новое имя не может быть пустым");
        }
        FileEntity file = fileRepository.findById(fileId).orElseThrow(()->new FileUploadException("Такого файла нет"));
        requireOwner(file, username);
        file.setFilename(filename);
        fileRepository.save(file);
    }

    // Изменение защиты файла: пароль и лимит скачиваний по публичным ссылкам.
    @Override
    @Transactional
    public FilesListDTO fileUpdateSettings(Long fileId, String username, FileSettingsRequest request) {
        if (request == null) {
            throw new FileUploadException("Пустой запрос");
        }
        FileEntity file = fileRepository.findById(fileId).orElseThrow(()->new FileUploadException("Такого файла нет"));
        requireOwner(file, username);

        if (Boolean.TRUE.equals(request.removePassword())) {
            file.setPasswordHash(null);
        } else if (request.password() != null && !request.password().isEmpty()) {
            String normalizedPassword = normalizePassword(request.password());
            if (normalizedPassword == null) {
                throw new FileUploadException("Пароль должен быть не короче " + MIN_PASSWORD_LENGTH + " символов");
            }
            file.setPasswordHash(passwordEncoder.encode(normalizedPassword));
        }

        // maxDownloads в запросе — полное состояние: null означает «без ограничений»
        file.setMaxDownloads(normalizeMaxDownloads(request.maxDownloads()));

        if (Boolean.TRUE.equals(request.resetDownloadCount())) {
            file.setDownloadCount(0L);
        }

        return dtoMapper.createDTO(fileRepository.save(file));
    }

    @Override
    public String fileShare(Long fileId, String username, Long minutes) {
        FileEntity file = fileRepository.findById(fileId).orElseThrow(()->new FileUploadException("Такого файла нет"));
        requireOwner(file, username);
        if (minutes == null || minutes <= 0) {
            throw new FileUploadException("Срок действия ссылки должен быть больше нуля");
        }
        if (minutes > MAX_TIME_LENGTH_MINUTES) {
            throw new FileUploadException("Срок действия ссылки не может превышать " + MAX_TIME_LENGTH_MINUTES + " минут (1 год)");
        }
        ShareEntity share = new ShareEntity(file, minutes);
        return shareRepository.save(share).getToken();
    }

    @Transactional(readOnly = true)
    @Override
    public ShareInfoDTO fileShareInfo(String token) {
        ShareEntity share = requireActiveShare(token);
        return buildShareInfo(share, share.getFile());
    }

    @Transactional
    @Override
    public ResponseEntity<Resource> fileGetByShareToken(String token, String password) {
        ShareEntity share = requireActiveShare(token);
        FileEntity fileEntity = share.getFile();

        if (fileEntity.hasPassword()) {
            if (password == null || password.isEmpty()) {
                throw new FileUploadException("Файл защищён паролем — введите пароль");
            }
            // Попытка резервируется до проверки пароля: лимит попыток нельзя обойти
            // параллельными запросами.
            reservePasswordAttempt(token);
            if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES
                    || !passwordEncoder.matches(password, fileEntity.getPasswordHash())) {
                throw new FileUploadException("Неверный пароль");
            }
            clearFailedPasswordAttempts(token);
        }

        // Счётчик увеличивается атомарно и только если лимит не исчерпан
        // (ownerId в условии — колонка распределения Citus, запрос идёт на один шард)
        int updated = fileRepository.incrementDownloadCountIfAllowed(fileEntity.getId(), fileEntity.getOwner().getId());
        if (updated == 0) {
            throw new FileUploadException("Лимит скачиваний файла исчерпан");
        }

        // Трафик скачивания по публичной ссылке относится к владельцу файла
        DownloadDecision decision = subscriptionService.registerDownload(
                fileEntity.getOwner().getId(), fileEntity.getSize());
        Resource file = storageService.loadAsResource(fileEntity.getUniqueFileName());
        if (decision.throttled()) {
            file = new ThrottledResource(file, SubscriptionService.SLOW_SPEED_BYTES_PER_SECOND);
        }
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION, contentDisposition(fileEntity.getFilename()))
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .header(THROTTLED_HEADER, decision.throttled() ? "1" : "0")
                .body(file);
    }

    private ShareEntity requireActiveShare(String token) {
        ShareEntity share = shareRepository.findByToken(token);
        if (share == null || share.isExpired()) {
            throw new FileUploadException("Ссылка не найдена или срок её действия истёк");
        }
        FileEntity file = share.getFile();
        if (file == null || (file.getDeleteAt() != null && file.getDeleteAt().isBefore(LocalDateTime.now()))) {
            throw new FileUploadException("Ссылка не найдена или срок её действия истёк");
        }
        return share;
    }

    private ShareInfoDTO buildShareInfo(ShareEntity share, FileEntity file) {
        long count = file.downloadCountValue();
        Integer max = file.getMaxDownloads();
        Long remaining = max == null ? null : Math.max(0L, max - count);
        return new ShareInfoDTO(
                file.getFilename(),
                file.getSize(),
                file.hasPassword(),
                max,
                count,
                remaining,
                share.getExpiresAt()
        );
    }

    // Пароль: пустая строка/пробелы означают «пароль не задан»
    private String normalizePassword(String raw) {
        if (raw == null || raw.isEmpty() || raw.isBlank()) {
            return null;
        }
        if (raw.length() < MIN_PASSWORD_LENGTH) {
            throw new FileUploadException("Пароль должен быть не короче " + MIN_PASSWORD_LENGTH + " символов");
        }
        if (raw.length() > MAX_PASSWORD_LENGTH) {
            throw new FileUploadException("Пароль не должен превышать " + MAX_PASSWORD_LENGTH + " символов");
        }
        if (raw.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
            throw new FileUploadException("Пароль не должен превышать " + MAX_PASSWORD_BYTES + " байта");
        }
        return raw;
    }

    private Integer normalizeMaxDownloads(Integer raw) {
        if (raw == null) {
            return null;
        }
        if (raw < 1) {
            throw new FileUploadException("Лимит скачиваний должен быть больше нуля");
        }
        if (raw > MAX_MAX_DOWNLOADS) {
            throw new FileUploadException("Слишком большой лимит скачиваний (максимум " + MAX_MAX_DOWNLOADS + ")");
        }
        return raw;
    }

    // Резервирует попытку ввода пароля: не больше MAX_FAILED_PASSWORD_ATTEMPTS
    // неудачных попыток за окно FAILED_PASSWORD_WINDOW_MILLIS на токен ссылки.
    private void reservePasswordAttempt(String token) {
        Deque<Long> attempts = failedPasswordAttempts.computeIfAbsent(token, key -> new ArrayDeque<>());
        long threshold = System.currentTimeMillis() - FAILED_PASSWORD_WINDOW_MILLIS;
        synchronized (attempts) {
            while (!attempts.isEmpty() && attempts.peekFirst() < threshold) {
                attempts.pollFirst();
            }
            if (attempts.size() >= MAX_FAILED_PASSWORD_ATTEMPTS) {
                throw new FileUploadException("Слишком много неверных попыток ввода пароля — попробуйте позже");
            }
            attempts.addLast(System.currentTimeMillis());
        }
    }

    private void clearFailedPasswordAttempts(String token) {
        failedPasswordAttempts.remove(token);
    }

    private void requireNotExpired(FileEntity file) {
        if (file.getDeleteAt() != null && file.getDeleteAt().isBefore(LocalDateTime.now())) {
            throw new FileUploadException("Срок хранения файла истёк");
        }
    }

    // Безопасное имя файла: без путей, управляющих символов и запрещённых в Windows
    // символов, с ограничением длины. Пустое или состоящее из одних точек/пробелов
    // имя -> null (вызывающий код решает, какое имя подставить).
    static String sanitizeFilename(String raw) {
        if (raw == null) {
            return null;
        }
        String name = raw.replace('\\', '/');
        int slash = name.lastIndexOf('/');
        if (slash >= 0) {
            name = name.substring(slash + 1);
        }
        name = name.replaceAll("[\\p{Cntrl}]", "")
                .replaceAll("[<>:\"|?*]", "_")
                .trim()
                .replaceAll("^[.]+", "")
                .replaceAll("[. ]+$", "");
        if (name.isBlank()) {
            return null;
        }
        if (name.length() > MAX_FILENAME_LENGTH) {
            int dot = name.lastIndexOf('.');
            if (dot > 0 && name.length() - dot <= 16) {
                name = name.substring(0, MAX_FILENAME_LENGTH - (name.length() - dot)) + name.substring(dot);
            } else {
                name = name.substring(0, MAX_FILENAME_LENGTH);
            }
            name = name.replaceAll("[. ]+$", "");
            if (name.isBlank()) {
                return null;
            }
        }
        return name;
    }

    private String contentDisposition(String originalFilename) {
        return ContentDisposition.attachment()
                .filename(originalFilename == null ? "file" : originalFilename, StandardCharsets.UTF_8)
                .build()
                .toString();
    }
}
