package Tpu_8K31.uploadingfiles.files;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ShareRepository extends JpaRepository<ShareEntity, Long> {
    ShareEntity findByToken(String token);
    java.util.List<ShareEntity> findByFile(FileEntity file);
}
