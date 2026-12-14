package Tpu_8K31.uploadingfiles.downloads;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;

// HTTP-клиент к отдельному сервису скачивания (контейнер downloader).
@Slf4j
@Component
public class DownloaderClient {

    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;
    private final String baseUrl;
    private final String token;

    public DownloaderClient(
            ObjectMapper objectMapper,
            @Value("${downloader.url:http://downloader:8000}") String baseUrl,
            @Value("${downloader.token:}") String token
    ) {
        this.objectMapper = objectMapper;
        this.baseUrl = baseUrl.replaceAll("/+$", "");
        this.token = token == null ? "" : token;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .build();
    }

    // Отправляет задачу в downloader. Возвращает jobId.
    // DownloadException — ссылка отклонена сервисом (сообщение можно показать пользователю).
    // DownloaderUnavailableException — сервис недоступен.
    public String submit(long taskId, String url) {
        try {
            String body = objectMapper.writeValueAsString(Map.of("taskId", taskId, "url", url));
            HttpRequest request = HttpRequest.newBuilder(URI.create(baseUrl + "/jobs"))
                    .timeout(Duration.ofSeconds(15))
                    .header("Content-Type", "application/json")
                    .header("X-Internal-Token", token)
                    .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() >= 200 && response.statusCode() < 300) {
                JsonNode node = objectMapper.readTree(response.body());
                String jobId = node.path("jobId").asText(null);
                if (jobId == null || jobId.isBlank()) {
                    throw new DownloaderUnavailableException("Сервис загрузки вернул некорректный ответ");
                }
                return jobId;
            }
            if (response.statusCode() == 400) {
                throw new DownloadException(extractError(response.body(), "Некорректная ссылка"));
            }
            log.warn("Downloader rejected job: HTTP {} {}", response.statusCode(), response.body());
            throw new DownloaderUnavailableException("Сервис загрузки временно недоступен");
        } catch (DownloadException | DownloaderUnavailableException e) {
            throw e;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new DownloaderUnavailableException("Сервис загрузки временно недоступен", e);
        } catch (Exception e) {
            log.warn("Downloader is unavailable: {}", e.getMessage());
            throw new DownloaderUnavailableException("Сервис загрузки временно недоступен", e);
        }
    }

    // Просит downloader отменить задачу. Ошибки не пробрасываются: отмена — best-effort.
    public void cancel(String jobId) {
        if (jobId == null || jobId.isBlank()) {
            return;
        }
        try {
            HttpRequest request = HttpRequest.newBuilder(
                            URI.create(baseUrl + "/jobs/" + URLEncoder.encode(jobId, StandardCharsets.UTF_8)))
                    .timeout(Duration.ofSeconds(5))
                    .header("X-Internal-Token", token)
                    .DELETE()
                    .build();
            httpClient.send(request, HttpResponse.BodyHandlers.discarding());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.warn("Не удалось отменить задачу загрузки {}: прервано", jobId);
        } catch (Exception e) {
            log.warn("Не удалось отменить задачу загрузки {}: {}", jobId, e.getMessage());
        }
    }

    private String extractError(String body, String fallback) {
        try {
            JsonNode node = objectMapper.readTree(body);
            String error = node.path("error").asText(null);
            if (error != null && !error.isBlank()) {
                return error;
            }
        } catch (Exception ignored) {
            // тело не JSON — используем запасной текст
        }
        return fallback;
    }
}
