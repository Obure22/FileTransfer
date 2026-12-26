package Tpu_8K31.uploadingfiles.storage;

import Tpu_8K31.uploadingfiles.compression.CompressionException;
import Tpu_8K31.uploadingfiles.compression.FtcContainer;
import Tpu_8K31.uploadingfiles.compression.FtcFormat;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;
import org.springframework.util.FileSystemUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.util.UUID;
import java.util.stream.Stream;

@Slf4j
@Service
public class FileSystemStorageService implements StorageService {

	private final Path rootLocation;

	public FileSystemStorageService(StorageProperties properties) {
		this.rootLocation = Paths.get(properties.getLocation()).toAbsolutePath().normalize();
	}

	// Сохранение файла пользователя: потоково сжимаем в собственный контейнер FTC1
	// во временный файл и атомарно переименовываем в <uuid>. Исходные байты на диск
	// не попадают — даже если загрузили zip, внутри контейнера сжимается всё, что сжимается.
	@Override
	public StoredFileInfo store(MultipartFile file, String uniqueName) {
		try {
			if (file.isEmpty()) {
				throw new StorageException("Cannot store empty file.");
			}
			Path destinationFile = resolveSafe(uniqueName);
			Path temp = tempPath("store");
			try {
				FtcContainer.CompressionResult result;
				try (InputStream inputStream = file.getInputStream()) {
					result = FtcContainer.compress(inputStream, temp);
				}
				moveReplace(temp, destinationFile);
				return new StoredFileInfo(result.originalSize(), result.storedSize(), true);
			} catch (IOException | RuntimeException e) {
				deleteQuietly(temp);
				throw e;
			}
		} catch (IOException e) {
			throw new StorageException("Failed to store file.", e);
		} catch (CompressionException e) {
			throw new StorageException("Failed to compress file.", e);
		}
	}

	// Фоновое сжатие сырого файла, попавшего в хранилище от downloader.
	@Override
	public StoredFileInfo compressStored(String uniqueName) {
		Path path = resolveSafe(uniqueName);
		try {
			if (!Files.isRegularFile(path)) {
				throw new StorageFileNotFoundException("Could not read file: " + uniqueName);
			}
			long currentSize = Files.size(path);
			FtcFormat.Header already = FtcContainer.tryReadHeader(path);
			if (already != null) {
				return new StoredFileInfo(already.originalSize(), currentSize, true);
			}
			Path temp = tempPath("pack");
			try {
				FtcContainer.CompressionResult result;
				try (InputStream in = Files.newInputStream(path)) {
					result = FtcContainer.compress(in, temp);
				}
				// Файл могли удалить (истёк срок) или сжать параллельно — не перезаписываем вслепую.
				if (!Files.isRegularFile(path)) {
					deleteQuietly(temp);
					throw new StorageException("File was removed during compression");
				}
				FtcFormat.Header raced = FtcContainer.tryReadHeader(path);
				if (raced != null) {
					deleteQuietly(temp);
					return new StoredFileInfo(raced.originalSize(), Files.size(path), true);
				}
				moveReplace(temp, path);
				log.info("Stored file {} compressed by FTC1: {} -> {} bytes",
						uniqueName, result.originalSize(), result.storedSize());
				return new StoredFileInfo(result.originalSize(), result.storedSize(), true);
			} catch (IOException | RuntimeException e) {
				deleteQuietly(temp);
				throw e;
			}
		} catch (IOException e) {
			throw new StorageException("Failed to compress stored file.", e);
		} catch (CompressionException e) {
			throw new StorageException("Failed to compress stored file.", e);
		}
	}

	@Override
	public Stream<Path> loadAll() {
		try {
			return Files.walk(this.rootLocation, 1)
					.filter(path -> !path.equals(this.rootLocation))
					.map(this.rootLocation::relativize);
		} catch (IOException e) {
			throw new StorageException("Failed to read stored files", e);
		}
	}

	@Override
	public Path load(String filename) {
		return rootLocation.resolve(filename);
	}

	@Override
	public Resource loadAsResource(String filename) {
		try {
			Path file = resolveSafe(filename);
			if (!Files.isRegularFile(file) || !Files.isReadable(file)) {
				throw new StorageFileNotFoundException("Could not read file: " + filename);
			}
			return new FtcResource(file);
		} catch (IOException e) {
			throw new StorageFileNotFoundException("Could not read file: " + filename, e);
		}
	}

	@Override
	public void deleteAll() {
		FileSystemUtils.deleteRecursively(rootLocation.toFile());
	}

	@Override
	public void delete(String uniqueFileName) {
		try {
			Files.deleteIfExists(resolveSafe(uniqueFileName));
		} catch (IOException e) {
			throw new StorageException("Couldn't delete", e);
		}
	}

	@Override
	public void init() {
		try {
			Files.createDirectories(rootLocation);
		} catch (IOException e) {
			throw new StorageException("Could not initialize storage", e);
		}
	}

	private Path resolveSafe(String name) {
		Path resolved = rootLocation.resolve(Paths.get(name)).normalize().toAbsolutePath();
		if (!resolved.startsWith(rootLocation)) {
			throw new StorageException("Invalid stored file name");
		}
		return resolved;
	}

	private Path tempPath(String prefix) {
		return rootLocation.resolve(".tmp-" + prefix + "-" + UUID.randomUUID());
	}

	private void moveReplace(Path temp, Path target) throws IOException {
		try {
			Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
		} catch (AtomicMoveNotSupportedException e) {
			Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
		}
	}

	private void deleteQuietly(Path path) {
		try {
			Files.deleteIfExists(path);
		} catch (IOException e) {
			log.warn("Could not delete temp file {}: {}", path, e.getMessage());
		}
	}
}
