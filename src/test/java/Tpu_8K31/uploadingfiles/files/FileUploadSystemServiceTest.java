package Tpu_8K31.uploadingfiles.files;

import Tpu_8K31.uploadingfiles.storage.StorageService;
import Tpu_8K31.uploadingfiles.storage.StoredFileInfo;
import Tpu_8K31.uploadingfiles.subscription.DownloadDecision;
import Tpu_8K31.uploadingfiles.subscription.SubscriptionService;
import Tpu_8K31.uploadingfiles.user.UserEntity;
import Tpu_8K31.uploadingfiles.user.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.multipart.MultipartFile;

import java.time.LocalDateTime;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class FileUploadSystemServiceTest {

    private UserRepository userRepository;
    private StorageService storageService;
    private FileRepository fileRepository;
    private ShareRepository shareRepository;
    private DTOMapper dtoMapper;
    private PasswordEncoder passwordEncoder;
    private SubscriptionService subscriptionService;
    private FileUploadSystemService service;
    private UserEntity owner;

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        storageService = mock(StorageService.class);
        fileRepository = mock(FileRepository.class);
        shareRepository = mock(ShareRepository.class);
        dtoMapper = mock(DTOMapper.class);
        passwordEncoder = mock(PasswordEncoder.class);
        subscriptionService = mock(SubscriptionService.class);
        service = new FileUploadSystemService(userRepository, storageService, fileRepository,
                shareRepository, dtoMapper, passwordEncoder, subscriptionService);
        owner = new UserEntity("alice", "alice@example.com", "hash");
        owner.setId(10L);
    }

    private FileEntity sharedFile(String passwordHash) {
        FileEntity file = new FileEntity("f.txt", "uuid", null, 10, 60L);
        file.setId(5L);
        file.setOwner(owner);
        file.setDeleteAt(LocalDateTime.now().plusHours(1));
        if (passwordHash != null) {
            file.setPasswordHash(passwordHash);
        }
        return file;
    }

    @Test
    void sanitizeFilenameStripsPathsAndControlCharacters() {
        assertEquals("passwd", FileUploadSystemService.sanitizeFilename("../../etc/passwd"));
        assertEquals("report.txt", FileUploadSystemService.sanitizeFilename("C:\\Users\\me\\report.txt"));
        assertEquals("badname_.txt", FileUploadSystemService.sanitizeFilename("bad\nname?.txt"));
        assertNull(FileUploadSystemService.sanitizeFilename("..."));
        assertNull(FileUploadSystemService.sanitizeFilename("   "));
        assertNull(FileUploadSystemService.sanitizeFilename(null));

        String longName = "a".repeat(300) + ".txt";
        String safe = FileUploadSystemService.sanitizeFilename(longName);
        assertEquals(FileUploadSystemService.MAX_FILENAME_LENGTH, safe.length());
        assertTrue(safe.endsWith(".txt"));
    }

    @Test
    void uploadSanitizesFilenameAndStoresMetadata() {
        when(userRepository.findByUsername("alice")).thenReturn(owner);
        when(storageService.store(any(MultipartFile.class), anyString()))
                .thenReturn(new StoredFileInfo(1024, 512, true));
        when(fileRepository.save(any(FileEntity.class))).thenAnswer(inv -> inv.getArgument(0));
        MockMultipartFile file = new MockMultipartFile("file", "..\\..\\secret\\report.txt",
                "text/plain", new byte[]{1, 2, 3});

        service.fileUpload(file, "alice", 60L, null, null);

        ArgumentCaptor<FileEntity> captor = ArgumentCaptor.forClass(FileEntity.class);
        verify(fileRepository).save(captor.capture());
        FileEntity saved = captor.getValue();
        assertEquals("report.txt", saved.getFilename());
        assertEquals(1024L, saved.getSize());
        assertEquals(512L, saved.getStoredSize().longValue());
        assertTrue(saved.getUniqueFileName().matches(
                "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"));
        assertNotNull(saved.getDeleteAt());
        assertEquals(owner, saved.getOwner());
    }

    @Test
    void uploadRejectsInvalidTimeLength() {
        MockMultipartFile file = new MockMultipartFile("file", "a.txt", "text/plain", new byte[]{1});

        assertThrows(FileUploadException.class, () -> service.fileUpload(file, "alice", null, null, null));
        assertThrows(FileUploadException.class, () -> service.fileUpload(file, "alice", 0L, null, null));
        assertThrows(FileUploadException.class, () -> service.fileUpload(file, "alice", -10L, null, null));
        assertThrows(FileUploadException.class, () -> service.fileUpload(file, "alice",
                FileUploadSystemService.MAX_TIME_LENGTH_MINUTES + 1, null, null));

        verifyNoInteractions(userRepository, storageService);
    }

    @Test
    void uploadRejectsPasswordLongerThanBcryptLimit() {
        MockMultipartFile file = new MockMultipartFile("file", "a.txt", "text/plain", new byte[]{1});

        assertThrows(FileUploadException.class,
                () -> service.fileUpload(file, "alice", 60L, "a".repeat(73), null));

        verifyNoInteractions(userRepository, storageService);
    }

    @Test
    void renameSanitizesFilename() {
        FileEntity file = sharedFile(null);
        when(fileRepository.findById(5L)).thenReturn(Optional.of(file));

        service.fileRename(5L, "alice", "../folder/bad\nname?.txt");

        assertEquals("badname_.txt", file.getFilename());
        verify(fileRepository).save(file);
    }

    @Test
    void renameRejectsEmptyOrUnsafeOnlyName() {
        assertThrows(FileUploadException.class, () -> service.fileRename(5L, "alice", "   "));
        assertThrows(FileUploadException.class, () -> service.fileRename(5L, "alice", "..."));

        verifyNoInteractions(fileRepository);
    }

    @Test
    void expiredFileCannotBeDownloadedByOwner() {
        FileEntity file = sharedFile(null);
        file.setDeleteAt(LocalDateTime.now().minusMinutes(1));
        when(fileRepository.findById(5L)).thenReturn(Optional.of(file));

        FileUploadException e = assertThrows(FileUploadException.class, () -> service.fileGet(5L, "alice"));

        assertEquals("Срок хранения файла истёк", e.getMessage());
        verifyNoInteractions(subscriptionService, storageService);
    }

    @Test
    void otherUserCannotAccessFile() {
        FileEntity file = sharedFile(null);
        when(fileRepository.findById(5L)).thenReturn(Optional.of(file));

        assertThrows(AccessDeniedException.class, () -> service.fileGet(5L, "bob"));

        verifyNoInteractions(subscriptionService, storageService);
    }

    @Test
    void shareRejectsTooLongLifetime() {
        FileEntity file = sharedFile(null);
        when(fileRepository.findById(5L)).thenReturn(Optional.of(file));

        assertThrows(FileUploadException.class, () -> service.fileShare(5L, "alice", 0L));
        assertThrows(FileUploadException.class, () -> service.fileShare(5L, "alice", -1L));
        assertThrows(FileUploadException.class, () -> service.fileShare(5L, "alice", Long.MAX_VALUE));

        verifyNoInteractions(shareRepository);
    }

    @Test
    void expiredFileShareIsRejected() {
        FileEntity file = sharedFile(null);
        file.setDeleteAt(LocalDateTime.now().minusMinutes(1));
        when(shareRepository.findByToken("share-token")).thenReturn(new ShareEntity(file, 60L));

        assertThrows(FileUploadException.class, () -> service.fileShareInfo("share-token"));
        assertThrows(FileUploadException.class, () -> service.fileGetByShareToken("share-token", null));
    }

    @Test
    void passwordAttemptsOnShareAreLimited() {
        FileEntity file = sharedFile("bcrypt-hash");
        when(shareRepository.findByToken("share-token")).thenReturn(new ShareEntity(file, 60L));
        when(passwordEncoder.matches(anyString(), eq("bcrypt-hash"))).thenReturn(false);

        for (int i = 0; i < FileUploadSystemService.MAX_FAILED_PASSWORD_ATTEMPTS; i++) {
            FileUploadException e = assertThrows(FileUploadException.class,
                    () -> service.fileGetByShareToken("share-token", "wrong"));
            assertEquals("Неверный пароль", e.getMessage());
        }

        FileUploadException throttled = assertThrows(FileUploadException.class,
                () -> service.fileGetByShareToken("share-token", "wrong"));
        assertTrue(throttled.getMessage().contains("Слишком много неверных попыток"));
    }

    @Test
    void successfulPasswordClearsFailedAttempts() {
        FileEntity file = sharedFile("bcrypt-hash");
        when(shareRepository.findByToken("share-token")).thenReturn(new ShareEntity(file, 60L));
        when(passwordEncoder.matches(eq("good-password"), eq("bcrypt-hash"))).thenReturn(true);
        when(passwordEncoder.matches(eq("wrong"), eq("bcrypt-hash"))).thenReturn(false);
        when(fileRepository.incrementDownloadCountIfAllowed(5L, 10L)).thenReturn(1);
        when(subscriptionService.registerDownload(10L, 10L))
                .thenReturn(new DownloadDecision(false, 0, 10, 1000, "FREE"));
        when(storageService.loadAsResource("uuid"))
                .thenReturn(new ByteArrayResource(new byte[]{1, 2, 3}));

        for (int i = 0; i < 2; i++) {
            assertThrows(FileUploadException.class,
                    () -> service.fileGetByShareToken("share-token", "wrong"));
        }
        ResponseEntity<Resource> response = service.fileGetByShareToken("share-token", "good-password");
        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertNotNull(response.getBody());

        // После успешного ввода счётчик неудачных попыток сброшен: снова доступны 10 попыток
        for (int i = 0; i < 10; i++) {
            FileUploadException e = assertThrows(FileUploadException.class,
                    () -> service.fileGetByShareToken("share-token", "wrong"));
            assertEquals("Неверный пароль", e.getMessage());
        }
        FileUploadException throttled = assertThrows(FileUploadException.class,
                () -> service.fileGetByShareToken("share-token", "wrong"));
        assertTrue(throttled.getMessage().contains("Слишком много неверных попыток"));
    }
}
