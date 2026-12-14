package Tpu_8K31.uploadingfiles.files;

import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.Resource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.security.Principal;
import java.util.List;

@Slf4j
@RestController
@RequestMapping("/api")
public class FileUploadController {

	private final FileUploadService fileUploadService;

	public FileUploadController(FileUploadService fileUploadService) {
        this.fileUploadService = fileUploadService;
    }

	// Загрузка файла с указанием владельца. С фронта подаётся кол-во времени до исчезновения файла в минутах.
	// Необязательно: password — пароль для скачивания по ссылке, maxDownloads — лимит скачиваний по ссылкам.
	@PostMapping("/upload")
	public ResponseEntity<String> uploadFile(@RequestParam("file") MultipartFile file,
											@RequestParam("timeLength") Long timeLength,
											@RequestParam(value = "password", required = false) String password,
											@RequestParam(value = "maxDownloads", required = false) Integer maxDownloads,
											Principal principal) {
		String username = principal.getName();
		fileUploadService.fileUpload(file, username, timeLength, password, maxDownloads);
		return ResponseEntity.ok().body("Файл загружен");
	}

	// Получить файлы конкретного пользователя
	@GetMapping("/files/user")
	public List<FilesListDTO> getFilesByUser(Principal principal) {
		String username = principal.getName();
		return fileUploadService.getUserFiles(username);
	}

	// Скачать файл (только владелец)
	@GetMapping("/files/{fileId}")
	public ResponseEntity<Resource> getFile(@PathVariable Long fileId, Principal principal) {
		return fileUploadService.fileGet(fileId, principal.getName());
	}

	// Информация о файле (только владелец)
	@GetMapping("/files/{fileId}/info")
	public FilesListDTO getFileInfo(@PathVariable Long fileId, Principal principal) {
		return fileUploadService.fileInfo(fileId, principal.getName());
	}

	// Удалить файл (только владелец)
	@DeleteMapping("/files/{fileId}")
	public ResponseEntity<?> deleteFile(@PathVariable Long fileId, Principal principal){
		return fileUploadService.fileDelete(fileId, principal.getName());
	}

	// Переименовать файл (только владелец)
	@PatchMapping("/files/{fileId}")
	public ResponseEntity<?> renameFile(@PathVariable Long fileId, @RequestParam("newName") String newName,
										Principal principal) {
		fileUploadService.fileRename(fileId, principal.getName(), newName);
		return ResponseEntity.ok().body("Файл переименован");
	}

	// Изменить защиту файла: пароль и лимит скачиваний (только владелец)
	@PutMapping("/files/{fileId}/settings")
	public FilesListDTO updateFileSettings(@PathVariable Long fileId,
										   @RequestBody FileSettingsRequest request,
										   Principal principal) {
		return fileUploadService.fileUpdateSettings(fileId, principal.getName(), request);
	}

	// Создать публичную ссылку на скачивание (только владелец)
	@PostMapping("/files/{fileId}/share")
	public ResponseEntity<?> shareFile(@PathVariable Long fileId, @RequestParam("minutes") Long minutes,
									   Principal principal) {
		String token = fileUploadService.fileShare(fileId, principal.getName(), minutes);
		return ResponseEntity.ok().body(java.util.Map.of("token", token, "url", "/share/" + token));
	}
}
