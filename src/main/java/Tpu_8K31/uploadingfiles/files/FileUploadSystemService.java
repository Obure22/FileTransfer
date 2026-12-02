package Tpu_8K31.uploadingfiles.files;

import Tpu_8K31.uploadingfiles.storage.StorageService;
import Tpu_8K31.uploadingfiles.user.UserEntity;
import Tpu_8K31.uploadingfiles.user.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.Resource;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

@Slf4j
@Service
public class FileUploadSystemService implements FileUploadService {

    private final UserRepository userRepository;
    private final StorageService storageService;
    private final FileRepository fileRepository;
    private final ShareRepository shareRepository;
    private final DTOMapper dtoMapper;

    public FileUploadSystemService(UserRepository userRepository, StorageService storageService, FileRepository fileRepository, ShareRepository shareRepository, DTOMapper dtoMapper) {
        this.userRepository = userRepository;
        this.storageService = storageService;
        this.fileRepository = fileRepository;
        this.shareRepository = shareRepository;
        this.dtoMapper = dtoMapper;
    }

    @Override
    public void fileUpload(MultipartFile file, String username, Long timeLength) {
        // Проверяем, есть ли пользователь
        UserEntity user = userRepository.findByUsername(username);

        // На диске храним только UUID-имя: оригинальное имя файла не участвует
        // в построении пути (защита от path traversal), оно лежит в БД
        String uniqueName = UUID.randomUUID().toString();

        // Сохраняем файл на диск
        storageService.store(file, uniqueName);

        // Сохраняем запись в базу
        FileEntity entity = new FileEntity(file.getOriginalFilename(),uniqueName, null, file.getSize(),timeLength);
        entity.setDeleteAt(entity.getUploadTime().plusMinutes(timeLength)); // в минутах
        entity.setOwner(user);
        try {
            fileRepository.save(entity);
        }
        catch(DataIntegrityViolationException e ){
            storageService.delete(uniqueName);
            throw new FileUploadException("Файл не загружен");
        }

    }

    @Transactional(readOnly = true)
    @Override
    public List<FilesListDTO> getUserFiles(String username) {
        UserEntity user = userRepository.findByUsername(username);
        if (user == null) {
            return List.of();
        }
        return user.getFiles().stream().map(dtoMapper::createDTO).toList();
    }

    @Transactional(readOnly = true)
    @Override
    public ResponseEntity<Resource> fileGet(Long fileId, String username) {
        FileEntity fileEntity = fileRepository.findById(fileId).orElseThrow(()->new FileUploadException("Такого файла нет"));
        requireOwner(fileEntity, username);
        Resource file = storageService.loadAsResource(fileEntity.getUniqueFileName());
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION, contentDisposition(fileEntity.getFilename()))
                .body(file);
    }

    @Override
    @Transactional
    public ResponseEntity<?> fileDelete(Long fileId, String username) {
        FileEntity file = fileRepository.findById(fileId).orElseThrow(()->new FileUploadException("Такого файла нет"));
        requireOwner(file, username);
        shareRepository.deleteAll(shareRepository.findByFile(file));
        fileRepository.delete(file);
        storageService.delete(file.getUniqueFileName());
        return ResponseEntity.ok().build();
    }

    private void requireOwner(FileEntity file, String username) {
        if (file.getOwner() == null || !file.getOwner().getUsername().equals(username)) {
            throw new AccessDeniedException("Нет доступа к этому файлу");
        }
    }

    @Override
    public FilesListDTO fileInfo(Long fileId, String username) {
        FileEntity file = fileRepository.findById(fileId).orElseThrow(()->new FileUploadException("Такого файла нет"));
        requireOwner(file, username);
        return dtoMapper.createDTO(file);
    }

    @Override
    public void fileRename(Long fileId, String username, String newName) {
        if (newName == null || newName.isBlank()) {
            throw new FileUploadException("Новое имя не может быть пустым");
        }
        FileEntity file = fileRepository.findById(fileId).orElseThrow(()->new FileUploadException("Такого файла нет"));
        requireOwner(file, username);
        file.setFilename(newName.strip());
        fileRepository.save(file);
    }

    @Override
    public String fileShare(Long fileId, String username, Long minutes) {
        FileEntity file = fileRepository.findById(fileId).orElseThrow(()->new FileUploadException("Такого файла нет"));
        requireOwner(file, username);
        if (minutes == null || minutes <= 0) {
            throw new FileUploadException("Срок действия ссылки должен быть больше нуля");
        }
        ShareEntity share = new ShareEntity(file, minutes);
        return shareRepository.save(share).getToken();
    }

    @Transactional(readOnly = true)
    @Override
    public ResponseEntity<Resource> fileGetByShareToken(String token) {
        ShareEntity share = shareRepository.findByToken(token);
        if (share == null || share.isExpired()) {
            throw new FileUploadException("Ссылка не найдена или срок её действия истёк");
        }
        FileEntity fileEntity = share.getFile();
        Resource file = storageService.loadAsResource(fileEntity.getUniqueFileName());
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION, contentDisposition(fileEntity.getFilename()))
                .body(file);
    }

    private String contentDisposition(String originalFilename) {
        return ContentDisposition.attachment()
                .filename(originalFilename == null ? "file" : originalFilename, StandardCharsets.UTF_8)
                .build()
                .toString();
    }
}
