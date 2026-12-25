package Tpu_8K31.uploadingfiles.user;

import Tpu_8K31.uploadingfiles.files.FileEntity;
import com.fasterxml.jackson.annotation.JsonManagedReference;
import jakarta.persistence.*;
import java.util.List;
import lombok.Getter;
import lombok.Setter;

@Entity
@Getter
@Setter
@Table(name = "users")
public class UserEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private String username;

    @Column(nullable = false, unique = true)
    private String email;

    @Column(nullable = false)
    private String password;

    // Подписка: тариф (FREE / PLUS / PLUS_PLUS / PLUS_PLUS_PLUS) и срок её действия.
    // Истёкшая подписка трактуется как FREE (см. SubscriptionService).
    @Column(name = "subscription_plan", length = 32)
    private String subscriptionPlan = "FREE";

    @Column(name = "subscription_expires_at")
    private java.time.LocalDateTime subscriptionExpiresAt;

    // Посуточный учёт скачанного трафика: период в формате YYYY-MM-DD и израсходованные байты
    @Column(name = "traffic_period", length = 10)
    private String trafficPeriod;

    @Column(name = "traffic_used_bytes")
    private Long trafficUsedBytes = 0L;

    // Один пользователь может иметь несколько файлов
    @JsonManagedReference
    @OneToMany(mappedBy = "owner", cascade = CascadeType.ALL, fetch = FetchType.LAZY)
    private List<FileEntity> files;

    public UserEntity() {}

    public UserEntity(String username, String email, String password) {
        this.username = username;
        this.email = email;
        this.password = password;
    }
}