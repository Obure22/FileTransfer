package Tpu_8K31.uploadingfiles.user;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface UserRepository extends JpaRepository<UserEntity, Long> {
    UserEntity findByUsername(String username);

    // --- Учёт трафика и подписки (reference-таблица users, только координатор) ---
    // Эти запросы выполняются в отдельной транзакции без обращений к распределённым
    // таблицам: Citus не разрешает менять reference-таблицу в одной транзакции
    // с параллельными операциями над распределёнными таблицами.

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = "UPDATE users SET traffic_used_bytes = 0, traffic_period = :period " +
            "WHERE id = :id AND (traffic_period IS NULL OR traffic_period <> :period)",
            nativeQuery = true)
    int resetTrafficPeriod(@Param("id") Long id, @Param("period") String period);

    @Query(value = "SELECT traffic_used_bytes FROM users WHERE id = :id", nativeQuery = true)
    Long findTrafficUsed(@Param("id") Long id);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = "UPDATE users SET traffic_used_bytes = COALESCE(traffic_used_bytes, 0) + :bytes WHERE id = :id",
            nativeQuery = true)
    int addTraffic(@Param("id") Long id, @Param("bytes") long bytes);
}
