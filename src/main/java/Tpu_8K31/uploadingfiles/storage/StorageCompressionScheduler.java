package Tpu_8K31.uploadingfiles.storage;

import Tpu_8K31.uploadingfiles.files.FileRepository;
import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Фоновое сжатие файлов, которые сервис downloader положил в общее хранилище
 * сырыми: он не знает про формат FTC1 и пишет файл как есть.
 *
 * Callback от downloader ждёт ответа не дольше 5 секунд и повторяет запрос при
 * таймауте, поэтому сжатие большого файла нельзя делать внутри обработки callback.
 * Задача ставится в пул и запускается только после коммита транзакции, в которой
 * создана запись о файле; до окончания сжатия файл читается как обычный сырой
 * (FtcResource понимает оба варианта), так что пользователь не ждёт.
 */
@Slf4j
@Service
public class StorageCompressionScheduler {

    private final StorageService storageService;
    private final FileRepository fileRepository;
    private final TransactionTemplate transactionTemplate;
    private final ExecutorService executor;
    private final AtomicInteger threadCounter = new AtomicInteger();

    public StorageCompressionScheduler(StorageService storageService,
                                       FileRepository fileRepository,
                                       PlatformTransactionManager transactionManager) {
        this.storageService = storageService;
        this.fileRepository = fileRepository;
        this.transactionTemplate = new TransactionTemplate(transactionManager);
        this.executor = Executors.newFixedThreadPool(2, runnable -> {
            Thread thread = new Thread(runnable, "ftc-compress-" + threadCounter.incrementAndGet());
            thread.setDaemon(true);
            return thread;
        });
    }

    public void scheduleAfterCommit(Long fileId, Long ownerId, String uniqueName) {
        if (TransactionSynchronizationManager.isSynchronizationActive()
                && TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    schedule(fileId, ownerId, uniqueName);
                }
            });
        } else {
            schedule(fileId, ownerId, uniqueName);
        }
    }

    private void schedule(Long fileId, Long ownerId, String uniqueName) {
        try {
            executor.execute(() -> runCompression(fileId, ownerId, uniqueName));
        } catch (RuntimeException e) {
            log.warn("Could not schedule FTC1 compression for file {}: {}", fileId, e.getMessage());
        }
    }

    private void runCompression(Long fileId, Long ownerId, String uniqueName) {
        try {
            StoredFileInfo info = storageService.compressStored(uniqueName);
            Integer updated = transactionTemplate.execute(status ->
                    fileRepository.updateStoredSize(fileId, ownerId, info.storedSize()));
            if (updated == null || updated == 0) {
                log.debug("Stored size not updated for file {} (deleted before compression finished?)", fileId);
            } else {
                log.info("Background FTC1 compression finished for file {}: {} -> {} bytes",
                        fileId, info.originalSize(), info.storedSize());
            }
        } catch (Exception e) {
            // Файл остаётся в хранилище как есть и читается как сырой — данные не теряются.
            log.warn("Background FTC1 compression failed for file {} ({}): {}", fileId, uniqueName, e.getMessage());
        }
    }

    @PreDestroy
    public void shutdown() {
        executor.shutdown();
        try {
            if (!executor.awaitTermination(5, TimeUnit.SECONDS)) {
                executor.shutdownNow();
            }
        } catch (InterruptedException e) {
            executor.shutdownNow();
            Thread.currentThread().interrupt();
        }
    }
}
