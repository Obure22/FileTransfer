package Tpu_8K31.uploadingfiles.subscription;

import Tpu_8K31.uploadingfiles.files.FileRepository;
import Tpu_8K31.uploadingfiles.user.UserEntity;
import Tpu_8K31.uploadingfiles.user.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.Arrays;
import java.util.List;

// Подписки, лимиты и помесячный учёт трафика.
//
// Модель:
//  - у пользователя есть тариф (FREE / PLUS / PLUS_PLUS / PLUS_PLUS_PLUS) и срок его действия;
//  - лимит трафика — на календарный месяц (UTC), при смене месяца счётчик сбрасывается;
//  - при исчерпании лимита скачивание идёт с ограничением скорости (SLOW_SPEED_BYTES_PER_SECOND);
//  - лимиты размера файла и количества файлов зависят от тарифа.
//
// Особенность Citus: таблица users — reference, а files/download_tasks — распределённые.
// Citus не разрешает менять reference-таблицу в одной транзакции с параллельными
// операциями над распределёнными таблицами, поэтому запись подписки и трафика
// выполняется в собственных коротких транзакциях (REQUIRES_NEW), без обращений к files.
@Slf4j
@Service
public class SubscriptionService {

    // Скорость скачивания после исчерпания месячного лимита трафика (256 КБ/с)
    public static final long SLOW_SPEED_BYTES_PER_SECOND = 256L * 1024;
    // Срок действия одной покупки подписки
    public static final int SUBSCRIPTION_PERIOD_DAYS = 30;

    private final UserRepository userRepository;
    private final FileRepository fileRepository;

    public SubscriptionService(UserRepository userRepository, FileRepository fileRepository) {
        this.userRepository = userRepository;
        this.fileRepository = fileRepository;
    }

    public List<SubscriptionPlanDTO> plans() {
        return Arrays.stream(SubscriptionPlan.values()).map(SubscriptionPlanDTO::from).toList();
    }

    // Активный тариф: истёкшая подписка считается бесплатным тарифом
    public SubscriptionPlan resolvePlan(UserEntity user) {
        SubscriptionPlan plan = SubscriptionPlan.fromId(user.getSubscriptionPlan());
        if (plan == null || !plan.isPaid()) {
            return SubscriptionPlan.FREE;
        }
        LocalDateTime expiresAt = user.getSubscriptionExpiresAt();
        if (expiresAt == null || !expiresAt.isAfter(LocalDateTime.now())) {
            return SubscriptionPlan.FREE;
        }
        return plan;
    }

    // Текущее состояние подписки. Только чтение (без записи в users).
    @Transactional(readOnly = true)
    public SubscriptionInfoDTO getInfo(String username) {
        UserEntity user = userRepository.findByUsername(username);
        if (user == null) {
            throw new SubscriptionException("Пользователь не найден");
        }
        return buildInfo(user);
    }

    // Покупка/продление подписки (демо-режим: платёжный шлюз не подключён).
    // Продление того же тарифа прибавляет 30 дней к текущему сроку; смена тарифа — 30 дней с сейчас.
    // Транзакция трогает только reference-таблицу users.
    @Transactional
    public void purchase(String username, String planId) {
        SubscriptionPlan target = SubscriptionPlan.fromId(planId);
        if (target == null || !target.isPaid()) {
            throw new SubscriptionException("Неизвестный тариф подписки");
        }
        UserEntity user = userRepository.findByUsername(username);
        if (user == null) {
            throw new SubscriptionException("Пользователь не найден");
        }
        LocalDateTime now = LocalDateTime.now();
        SubscriptionPlan current = resolvePlan(user);
        LocalDateTime base = now;
        if (current == target && user.getSubscriptionExpiresAt() != null
                && user.getSubscriptionExpiresAt().isAfter(now)) {
            base = user.getSubscriptionExpiresAt();
        }
        user.setSubscriptionPlan(target.getId());
        user.setSubscriptionExpiresAt(base.plusDays(SUBSCRIPTION_PERIOD_DAYS));
        userRepository.saveAndFlush(user);
        log.info("User {} purchased subscription {} until {}",
                user.getUsername(), target.getId(), user.getSubscriptionExpiresAt());
    }

    // Проверка лимитов перед загрузкой файла (размер и количество файлов).
    // Только чтение: можно вызывать внутри транзакций с распределёнными таблицами.
    @Transactional(readOnly = true)
    public void assertCanUpload(UserEntity user, long fileSizeBytes) {
        SubscriptionPlan plan = resolvePlan(user);
        if (fileSizeBytes > plan.getMaxFileSizeBytes()) {
            throw new SubscriptionException("Файл больше лимита тарифа «" + plan.getDisplayName() + "» (до "
                    + formatBytes(plan.getMaxFileSizeBytes())
                    + "). Оформите подписку в личном кабинете, чтобы увеличить лимит.");
        }
        assertFileCount(plan, fileRepository.countByOwnerId(user.getId()));
    }

    // Проверка лимита количества файлов (например, при постановке скачивания по ссылке)
    @Transactional(readOnly = true)
    public void assertCanUploadAnotherFile(UserEntity user) {
        SubscriptionPlan plan = resolvePlan(user);
        assertFileCount(plan, fileRepository.countByOwnerId(user.getId()));
    }

    // Проверка лимитов для уже скачанного по ссылке файла (размер + количество файлов)
    @Transactional(readOnly = true)
    public void assertCanAddFile(UserEntity user, long fileSizeBytes) {
        assertCanUpload(user, fileSizeBytes);
    }

    // Регистрирует скачивание в трафике владельца файла и решает, ограничивать ли скорость.
    // Скорость падает, если месячный лимит был исчерпан ещё до начала этого скачивания.
    // Выполняется в отдельной транзакции только по reference-таблице users (см. комментарий класса).
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public DownloadDecision registerDownload(Long ownerId, long bytes) {
        String period = YearMonth.now().toString();
        userRepository.resetTrafficPeriod(ownerId, period);
        Long usedBeforeRaw = userRepository.findTrafficUsed(ownerId);
        UserEntity user = userRepository.findById(ownerId).orElse(null);
        if (user == null) {
            return new DownloadDecision(false, 0L, Math.max(0L, bytes), 0L, SubscriptionPlan.FREE.getId());
        }
        long usedBefore = usedBeforeRaw == null ? 0L : usedBeforeRaw;
        SubscriptionPlan plan = resolvePlan(user);
        boolean throttled = usedBefore >= plan.getTrafficQuotaBytes();
        long add = Math.max(0L, bytes);
        userRepository.addTraffic(ownerId, add);
        long usedAfter = usedBefore + add;
        if (throttled) {
            log.info("User {} exceeded traffic quota ({} of {} bytes): download limited to {} B/s",
                    user.getUsername(), usedBefore, plan.getTrafficQuotaBytes(), SLOW_SPEED_BYTES_PER_SECOND);
        }
        return new DownloadDecision(throttled, usedBefore, usedAfter, plan.getTrafficQuotaBytes(), plan.getId());
    }

    private void assertFileCount(SubscriptionPlan plan, long count) {
        if (count >= plan.getMaxFiles()) {
            throw new SubscriptionException("Достигнут лимит количества файлов на тарифе «" + plan.getDisplayName()
                    + "» (" + plan.getMaxFiles()
                    + "). Удалите ненужные файлы или оформите подписку в личном кабинете.");
        }
    }

    private SubscriptionInfoDTO buildInfo(UserEntity user) {
        SubscriptionPlan plan = resolvePlan(user);
        String period = YearMonth.now().toString();
        long used = 0L;
        if (period.equals(user.getTrafficPeriod()) && user.getTrafficUsedBytes() != null) {
            used = Math.max(0L, user.getTrafficUsedBytes());
        }
        long quota = plan.getTrafficQuotaBytes();
        long remaining = Math.max(0L, quota - used);
        long fileCount = fileRepository.countByOwnerId(user.getId());
        LocalDateTime expiresAt = plan.isPaid() ? user.getSubscriptionExpiresAt() : null;
        LocalDateTime resetAt = YearMonth.now().plusMonths(1).atDay(1).atStartOfDay();
        return new SubscriptionInfoDTO(
                plan.getId(),
                plan.getDisplayName(),
                expiresAt,
                plan.getPriceRubPerMonth(),
                plan.getMaxFileSizeBytes(),
                plan.getMaxFiles(),
                quota,
                used,
                remaining,
                period,
                resetAt,
                used >= quota,
                SLOW_SPEED_BYTES_PER_SECOND,
                fileCount
        );
    }

    public static String formatBytes(long bytes) {
        if (bytes >= 1024L * 1024 * 1024) {
            return (bytes / (1024L * 1024 * 1024)) + " ГБ";
        }
        if (bytes >= 1024L * 1024) {
            return (bytes / (1024L * 1024)) + " МБ";
        }
        return bytes + " Б";
    }
}
