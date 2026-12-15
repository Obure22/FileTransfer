package Tpu_8K31.uploadingfiles;

import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.net.InetAddress;
import java.util.LinkedHashMap;
import java.util.Map;

// Эндпоинты для проверок живучести и готовности: используются readiness/liveness-пробами
// Kubernetes и healthcheck'ами балансировщика nginx.
@Slf4j
@RestController
public class HealthController {

    private final JdbcTemplate jdbcTemplate;
    private final String instanceId;

    public HealthController(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
        String host = "unknown";
        try {
            host = InetAddress.getLocalHost().getHostName();
        } catch (Exception e) {
            log.debug("Не удалось определить имя экземпляра: {}", e.getMessage());
        }
        this.instanceId = host;
    }

    // Liveness: процесс жив и принимает HTTP. База не проверяется намеренно:
    // недоступность БД не должна приводить к перезапуску подов.
    @GetMapping("/healthz")
    public Map<String, String> liveness() {
        Map<String, String> body = new LinkedHashMap<>();
        body.put("status", "UP");
        // Имя контейнера/пода — удобно для проверки распределения запросов балансировщиком
        body.put("instance", instanceId);
        return body;
    }

    // Readiness: можно ли направлять трафик на реплику — проверяем доступность БД.
    @GetMapping("/readyz")
    public ResponseEntity<Map<String, String>> readiness() {
        try {
            jdbcTemplate.queryForObject("select 1", Integer.class);
            return ResponseEntity.ok(Map.of("status", "UP"));
        } catch (Exception e) {
            log.warn("Readiness check failed: {}", e.getMessage());
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(Map.of("status", "DOWN"));
        }
    }
}
