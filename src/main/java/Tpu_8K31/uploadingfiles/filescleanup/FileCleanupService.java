package Tpu_8K31.uploadingfiles.filescleanup;

import Tpu_8K31.uploadingfiles.files.FileEntity;
import Tpu_8K31.uploadingfiles.files.FileRepository;
import Tpu_8K31.uploadingfiles.files.ShareRepository;
import Tpu_8K31.uploadingfiles.storage.StorageService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.List;

@Slf4j
@Service
public class FileCleanupService {
    private final FileRepository fileRepository;
    private final ShareRepository shareRepository;
    private final StorageService storageService;

    // При нескольких репликах фоновые задачи запускаются только на реплике-шедулере
    @Value("${app.scheduling.enabled:true}")
    private boolean schedulingEnabled;

    public FileCleanupService(FileRepository fileRepository, ShareRepository shareRepository, StorageService storageService) {
        this.fileRepository = fileRepository;
        this.shareRepository = shareRepository;
        this.storageService = storageService;
    }

    @Scheduled(fixedRate = 60000)
    public void deleteExpiredFiles(){
        if (!schedulingEnabled) {
            return;
        }
        List<FileEntity> expiredFiles = fileRepository.findByDeleteAtBefore(LocalDateTime.now());

        for (FileEntity file : expiredFiles){
            try {
                shareRepository.deleteAll(shareRepository.findByFile(file));
                storageService.delete(file.getUniqueFileName());
                fileRepository.delete(file);
            } catch (Exception e) {
                log.error("Failed to delete expired file {}", file.getId(), e);
            }
        }
    }
}
