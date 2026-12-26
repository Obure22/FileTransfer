package Tpu_8K31.uploadingfiles.files;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.List;

public interface FileRepository extends JpaRepository<FileEntity, Long> {
    FileEntity findByFilename(String filename);
    FileEntity findByUniqueFileName(String uniqueFileName);
    List<FileEntity> findByDeleteAtBefore(LocalDateTime time);

    // Количество файлов пользователя (ownerId — колонка распределения Citus)
    long countByOwnerId(Long ownerId);

    // Атомарно увеличивает счётчик скачиваний, только если лимит ещё не исчерпан.
    // Возвращает 1 при успехе и 0, если лимит достигнут (или файла нет).
    // ownerId — колонка распределения Citus: запрос уходит ровно на один шард.
    @Modifying(flushAutomatically = true)
    @Query("update FileEntity f set f.downloadCount = coalesce(f.downloadCount, 0) + 1 " +
            "where f.id = :id and f.owner.id = :ownerId " +
            "and (f.maxDownloads is null or coalesce(f.downloadCount, 0) < f.maxDownloads)")
    int incrementDownloadCountIfAllowed(@Param("id") Long id, @Param("ownerId") Long ownerId);

    // Записывает размер файла на диске после фонового сжатия FTC1.
    // ownerId — колонка распределения Citus: запрос уходит на один шард.
    @Modifying(flushAutomatically = true)
    @Query("update FileEntity f set f.storedSize = :storedSize " +
            "where f.id = :id and f.owner.id = :ownerId")
    int updateStoredSize(@Param("id") Long id, @Param("ownerId") Long ownerId,
                         @Param("storedSize") Long storedSize);
}
