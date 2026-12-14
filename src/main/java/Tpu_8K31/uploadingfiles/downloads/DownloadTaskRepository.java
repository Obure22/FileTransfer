package Tpu_8K31.uploadingfiles.downloads;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

public interface DownloadTaskRepository extends JpaRepository<DownloadTaskEntity, Long> {

    List<DownloadTaskEntity> findTop20ByOwnerUsernameOrderByIdDesc(String username);

    long countByOwnerUsernameAndStatusIn(String username, Collection<DownloadTaskStatus> statuses);

    List<DownloadTaskEntity> findByStatusInAndUpdatedAtBefore(Collection<DownloadTaskStatus> statuses, LocalDateTime before);

    @Modifying
    @Transactional
    @Query("update DownloadTaskEntity t set t.jobId = :jobId, t.updatedAt = :now where t.id = :id")
    int updateJobId(@Param("id") Long id, @Param("jobId") String jobId, @Param("now") LocalDateTime now);

    @Modifying
    @Transactional
    @Query("delete from DownloadTaskEntity t where t.status in :statuses and t.updatedAt < :before")
    int deleteFinishedBefore(@Param("statuses") Collection<DownloadTaskStatus> statuses, @Param("before") LocalDateTime before);
}
