package Tpu_8K31.uploadingfiles.files;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ShareRepository extends JpaRepository<ShareEntity, Long> {
    // Поиск по токену идёт по всем шардам (token не входит в ключ распределения);
    // на каждом шарде используется индекс uq_shares_token_owner (token, owner_id).
    ShareEntity findByToken(String token);

    java.util.List<ShareEntity> findByFile(FileEntity file);
}
