package Tpu_8K31.uploadingfiles.vault;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface VaultEntryRepository extends JpaRepository<VaultEntryEntity, Long> {
    List<VaultEntryEntity> findByOwnerUsernameOrderByUpdatedAtDescIdDesc(String username);
}
