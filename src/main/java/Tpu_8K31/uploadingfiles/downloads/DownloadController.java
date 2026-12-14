package Tpu_8K31.uploadingfiles.downloads;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;

// API пользователя для фонового скачивания файлов по ссылке.
@RestController
@RequestMapping("/api/downloads")
public class DownloadController {

    private final DownloadService downloadService;

    public DownloadController(DownloadService downloadService) {
        this.downloadService = downloadService;
    }

    // Запустить скачивание по ссылке
    @PostMapping
    public DownloadTaskDTO create(@RequestBody DownloadRequest request, Principal principal) {
        return downloadService.createTask(principal.getName(), request);
    }

    // Список задач пользователя (активные, ошибки и недавно завершённые)
    @GetMapping
    public List<DownloadTaskDTO> list(Principal principal) {
        return downloadService.listTasks(principal.getName());
    }

    // Убрать задачу из списка / отменить активную загрузку
    @DeleteMapping("/{taskId}")
    public ResponseEntity<Void> delete(@PathVariable Long taskId, Principal principal) {
        downloadService.deleteTask(taskId, principal.getName());
        return ResponseEntity.noContent().build();
    }
}
