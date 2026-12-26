package Tpu_8K31.uploadingfiles.downloads;

import Tpu_8K31.uploadingfiles.files.FileEntity;
import Tpu_8K31.uploadingfiles.files.FileRepository;
import Tpu_8K31.uploadingfiles.storage.StorageCompressionScheduler;
import Tpu_8K31.uploadingfiles.storage.StorageService;
import Tpu_8K31.uploadingfiles.subscription.SubscriptionException;
import Tpu_8K31.uploadingfiles.subscription.SubscriptionService;
import Tpu_8K31.uploadingfiles.user.UserEntity;
import Tpu_8K31.uploadingfiles.user.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

@Slf4j
@Service
public class DownloadService {

    public enum CallbackOutcome {
        OK,
        NOT_FOUND,
        CONFLICT,
        BAD_REQUEST
    }

    static final int MAX_ACTIVE_PER_USER = 3;
    static final long MAX_TIME_LENGTH_MINUTES = 525_600L; // 1 год

    private static final int MAX_URL_LENGTH = 2048;
    private static final Pattern UUID_PATTERN = Pattern.compile(
            "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");
    private static final List<DownloadTaskStatus> ACTIVE_STATUSES =
            List.of(DownloadTaskStatus.QUEUED, DownloadTaskStatus.DOWNLOADING);
    private static final List<DownloadTaskStatus> FINISHED_STATUSES =
            List.of(DownloadTaskStatus.DONE, DownloadTaskStatus.ERROR, DownloadTaskStatus.CANCELLED);

    // Если прогресс не приходит дольше этого времени, задача считается зависшей
    private static final long STALE_DOWNLOADING_MINUTES = 3;
    private static final long STALE_QUEUED_MINUTES = 60;

    private final DownloadTaskRepository taskRepository;
    private final UserRepository userRepository;
    private final FileRepository fileRepository;
    private final StorageService storageService;
    private final DownloaderClient downloaderClient;
    private final SubscriptionService subscriptionService;
    private final StorageCompressionScheduler compressionScheduler;

    // При нескольких репликах фоновые задачи запускаются только на реплике-шедулере
    @Value("${app.scheduling.enabled:true}")
    private boolean schedulingEnabled;

    public DownloadService(
            DownloadTaskRepository taskRepository,
            UserRepository userRepository,
            FileRepository fileRepository,
            StorageService storageService,
            DownloaderClient downloaderClient,
            SubscriptionService subscriptionService,
            StorageCompressionScheduler compressionScheduler
    ) {
        this.taskRepository = taskRepository;
        this.userRepository = userRepository;
        this.fileRepository = fileRepository;
        this.storageService = storageService;
        this.downloaderClient = downloaderClient;
        this.subscriptionService = subscriptionService;
        this.compressionScheduler = compressionScheduler;
    }

    // Создаёт задачу и передаёт её в downloader. Транзакция не оборачивает вызов
    // downloader, чтобы задача была уже закоммичена к моменту первого callback от него.
    public DownloadTaskDTO createTask(String username, DownloadRequest request) {
        if (request == null || request.url() == null || request.url().isBlank()) {
            throw new DownloadException("Укажите ссылку для скачивания");
        }
        String url = request.url().trim();
        if (url.length() > MAX_URL_LENGTH) {
            throw new DownloadException("Ссылка слишком длинная");
        }
        String lower = url.toLowerCase(Locale.ROOT);
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
            throw new DownloadException("Поддерживаются только ссылки http:// и https://");
        }
        Long timeLength = request.timeLength();
        if (timeLength == null || timeLength <= 0) {
            throw new DownloadException("Укажите срок хранения файла в минутах");
        }
        if (timeLength > MAX_TIME_LENGTH_MINUTES) {
            throw new DownloadException("Срок хранения не может превышать 525600 минут (1 год)");
        }

        UserEntity user = userRepository.findByUsername(username);
        if (user == null) {
            throw new DownloadException("Пользователь не найден");
        }

        long active = taskRepository.countByOwnerIdAndStatusIn(user.getId(), ACTIVE_STATUSES);
        if (active >= MAX_ACTIVE_PER_USER) {
            throw new DownloadException("Нельзя запустить больше " + MAX_ACTIVE_PER_USER
                    + " загрузок одновременно — дождитесь завершения текущих");
        }
        // Лимит количества файлов на тарифе (размер проверим, когда файл уже скачан)
        subscriptionService.assertCanUploadAnotherFile(user);

        DownloadTaskEntity task = new DownloadTaskEntity();
        task.setOwner(user);
        task.setSourceUrl(url);
        task.setTimeLength(timeLength);
        task.setStatus(DownloadTaskStatus.QUEUED);
        task = taskRepository.save(task);

        try {
            String jobId = downloaderClient.submit(task.getId(), url);
            LocalDateTime now = LocalDateTime.now();
            // Точечное обновление: callback от downloader мог уже успеть изменить статус задачи
            taskRepository.updateJobId(task.getId(), jobId, now);
            task.setJobId(jobId);
            task.setUpdatedAt(now);
        } catch (RuntimeException e) {
            taskRepository.deleteById(task.getId());
            throw e;
        }
        return DownloadTaskDTO.from(task);
    }

    @Transactional(readOnly = true)
    public List<DownloadTaskDTO> listTasks(String username) {
        UserEntity user = userRepository.findByUsername(username);
        if (user == null) {
            return List.of();
        }
        return taskRepository.findTop20ByOwnerIdOrderByIdDesc(user.getId()).stream()
                .map(DownloadTaskDTO::from)
                .toList();
    }

    // Удаляет задачу из списка пользователя; активную загрузку предварительно отменяет.
    @Transactional
    public void deleteTask(Long taskId, String username) {
        DownloadTaskEntity task = taskRepository.findById(taskId)
                .orElseThrow(() -> new DownloadException("Задача не найдена"));
        if (task.getOwner() == null || !task.getOwner().getUsername().equals(username)) {
            throw new AccessDeniedException("Нет доступа к этой задаче");
        }
        if (task.getStatus() == DownloadTaskStatus.QUEUED || task.getStatus() == DownloadTaskStatus.DOWNLOADING) {
            downloaderClient.cancel(task.getJobId());
        }
        taskRepository.delete(task);
    }

    // Обработка статуса от downloader. Вызывается внутри транзакции:
    // при успехе (DONE) создаётся обычный файл пользователя.
    @Transactional
    public CallbackOutcome handleStatus(long taskId, DownloadStatusPayload payload) {
        DownloadTaskEntity task = taskRepository.findById(taskId).orElse(null);
        if (task == null) {
            return CallbackOutcome.NOT_FOUND;
        }
        if (payload == null || payload.status() == null) {
            return CallbackOutcome.BAD_REQUEST;
        }
        DownloadTaskStatus incoming;
        try {
            incoming = DownloadTaskStatus.valueOf(payload.status().trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            return CallbackOutcome.BAD_REQUEST;
        }

        DownloadTaskStatus current = task.getStatus();
        boolean active = current == DownloadTaskStatus.QUEUED || current == DownloadTaskStatus.DOWNLOADING;
        LocalDateTime now = LocalDateTime.now();

        switch (incoming) {
            case DOWNLOADING -> {
                if (!active) {
                    return CallbackOutcome.OK; // устаревшее событие прогресса
                }
                task.setStatus(DownloadTaskStatus.DOWNLOADING);
                if (payload.downloadedBytes() != null) {
                    task.setDownloadedBytes(Math.max(0, payload.downloadedBytes()));
                }
                if (payload.totalBytes() != null && payload.totalBytes() > 0) {
                    task.setTotalBytes(payload.totalBytes());
                }
                task.setUpdatedAt(now);
                taskRepository.save(task);
                return CallbackOutcome.OK;
            }
            case DONE -> {
                if (!active) {
                    return CallbackOutcome.CONFLICT;
                }
                String uniqueName = payload.uniqueFileName();
                if (uniqueName == null || !UUID_PATTERN.matcher(uniqueName).matches()) {
                    return failTask(task, "Некорректное имя скачанного файла", now);
                }
                Path stored = storageService.load(uniqueName);
                if (stored == null || !Files.isRegularFile(stored)) {
                    return failTask(task, "Скачанный файл не найден в хранилище", now);
                }
                long size = payload.size() != null && payload.size() > 0
                        ? payload.size()
                        : (payload.downloadedBytes() != null ? payload.downloadedBytes() : 0L);
                if (size <= 0) {
                    return failTask(task, "Скачанный файл пуст", now);
                }

                // Проверяем лимиты тарифа владельца: размер скачанного файла и количество файлов
                try {
                    subscriptionService.assertCanAddFile(task.getOwner(), size);
                } catch (SubscriptionException e) {
                    return failTask(task, e.getMessage(), now);
                }

                String filename = sanitizeFilename(payload.filename());
                FileEntity file = new FileEntity(filename, uniqueName, null, size, task.getTimeLength());
                file.setOwner(task.getOwner());
                file.setDeleteAt(now.plusMinutes(task.getTimeLength()));
                file = fileRepository.save(file);

                // downloader кладёт файл в хранилище сырым; сжимаем его в FTC1 в фоне
                // после коммита транзакции, чтобы не задерживать ответ на callback.
                compressionScheduler.scheduleAfterCommit(file.getId(), task.getOwner().getId(), uniqueName);

                task.setStatus(DownloadTaskStatus.DONE);
                task.setFileId(file.getId());
                task.setFilename(filename);
                task.setDownloadedBytes(size);
                task.setTotalBytes(size);
                task.setError(null);
                task.setUpdatedAt(now);
                taskRepository.save(task);
                log.info("Download task {} finished: file {} ({} bytes) for user {}",
                        task.getId(), file.getId(), size, task.getOwner().getUsername());
                return CallbackOutcome.OK;
            }
            case ERROR -> {
                if (!active) {
                    return CallbackOutcome.OK;
                }
                String error = payload.error() == null || payload.error().isBlank()
                        ? "Не удалось скачать файл по ссылке"
                        : payload.error();
                task.setStatus(DownloadTaskStatus.ERROR);
                task.setError(truncate(error, 900));
                task.setUpdatedAt(now);
                taskRepository.save(task);
                return CallbackOutcome.OK;
            }
            case CANCELLED -> {
                if (active) {
                    task.setStatus(DownloadTaskStatus.CANCELLED);
                    task.setUpdatedAt(now);
                    taskRepository.save(task);
                }
                return CallbackOutcome.OK;
            }
            default -> {
                return CallbackOutcome.BAD_REQUEST;
            }
        }
    }

    private CallbackOutcome failTask(DownloadTaskEntity task, String error, LocalDateTime now) {
        task.setStatus(DownloadTaskStatus.ERROR);
        task.setError(error);
        task.setUpdatedAt(now);
        taskRepository.save(task);
        // CONFLICT сообщает downloader, что результат не принят и файл нужно удалить
        return CallbackOutcome.CONFLICT;
    }

    // Завершённые задачи храним час (для истории/отладки), затем удаляем записи.
    // Сами скачанные файлы живут по своему сроку хранения и удаляются FileCleanupService.
    @Scheduled(fixedDelay = 60_000)
    @Transactional
    public void cleanupFinishedTasks() {
        if (!schedulingEnabled) {
            return;
        }
        try {
            taskRepository.deleteFinishedBefore(FINISHED_STATUSES, LocalDateTime.now().minusHours(1));
        } catch (Exception e) {
            log.error("Failed to cleanup finished download tasks", e);
        }
    }

    // Страховка от зависших задач: если downloader перезапустился и не прислал финальный статус.
    @Scheduled(fixedDelay = 60_000)
    @Transactional
    public void failStaleTasks() {
        if (!schedulingEnabled) {
            return;
        }
        LocalDateTime now = LocalDateTime.now();
        List<DownloadTaskEntity> candidates = taskRepository.findByStatusInAndUpdatedAtBefore(
                ACTIVE_STATUSES, now.minusMinutes(STALE_DOWNLOADING_MINUTES));
        for (DownloadTaskEntity task : candidates) {
            boolean stale = task.getStatus() == DownloadTaskStatus.DOWNLOADING
                    || task.getUpdatedAt().isBefore(now.minusMinutes(STALE_QUEUED_MINUTES));
            if (!stale) {
                continue;
            }
            try {
                downloaderClient.cancel(task.getJobId());
                task.setStatus(DownloadTaskStatus.ERROR);
                task.setError("Загрузка зависла: сервис загрузки не отвечает");
                task.setUpdatedAt(now);
                taskRepository.save(task);
                log.warn("Download task {} marked as stale", task.getId());
            } catch (Exception e) {
                log.error("Failed to fail stale download task {}", task.getId(), e);
            }
        }
    }

    private String sanitizeFilename(String raw) {
        if (raw == null) {
            return "download";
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
            return "download";
        }
        if (name.length() > 200) {
            int dot = name.lastIndexOf('.');
            if (dot > 0 && name.length() - dot <= 16) {
                name = name.substring(0, 200 - (name.length() - dot)) + name.substring(dot);
            } else {
                name = name.substring(0, 200);
            }
        }
        return name;
    }

    private String truncate(String value, int max) {
        String stripped = value.strip();
        return stripped.length() <= max ? stripped : stripped.substring(0, max);
    }
}
