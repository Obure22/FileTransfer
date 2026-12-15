package Tpu_8K31.uploadingfiles.vault;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface VaultEntryRepository extends JpaRepository<VaultEntryEntity, Long> {
    // ownerId — колонка распределения Citus: выборка записей пользователя идёт на один шард
    List<VaultEntryEntity> findByOwnerIdOrderByUpdatedAtDescIdDesc(Long ownerId);
}
