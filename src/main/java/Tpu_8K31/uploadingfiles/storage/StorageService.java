package Tpu_8K31.uploadingfiles.storage;

import org.springframework.core.io.Resource;
import org.springframework.web.multipart.MultipartFile;

import java.nio.file.Path;
import java.util.stream.Stream;

public interface StorageService {
	void init();

	// Сохраняет файл в хранилище в собственном сжатом формате FTC1.
	StoredFileInfo store(MultipartFile file, String uniqueName);

	// Сжимает уже лежащий в хранилище сырой файл (например, скачанный сервисом downloader)
	// на месте. Идемпотентно: уже сжатый файл не сжимается повторно.
	StoredFileInfo compressStored(String uniqueName);

	Stream<Path> loadAll();
	Path load(String filename);
	Resource loadAsResource(String filename);
	void deleteAll();
	void delete(String uniqueFileName);
}
