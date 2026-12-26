package Tpu_8K31.uploadingfiles.exception;

import Tpu_8K31.uploadingfiles.downloads.DownloadException;
import Tpu_8K31.uploadingfiles.downloads.DownloaderUnavailableException;
import Tpu_8K31.uploadingfiles.files.FileUploadException;
import Tpu_8K31.uploadingfiles.security.LoginException;
import Tpu_8K31.uploadingfiles.storage.StorageFileNotFoundException;
import Tpu_8K31.uploadingfiles.subscription.SubscriptionException;
import Tpu_8K31.uploadingfiles.user.UserCreationException;
import Tpu_8K31.uploadingfiles.vault.VaultException;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@Slf4j
@RestControllerAdvice
public class GlobalExceptionHandler {
    @ExceptionHandler(UserCreationException.class)
    public ResponseEntity<String> handleUserCreationException(UserCreationException e){
        return ResponseEntity.badRequest().body(e.getMessage());
    }
    @ExceptionHandler(LoginException.class)
    public ResponseEntity<String> handleLoginException(LoginException e){
        return ResponseEntity.badRequest().body(e.getMessage());
    }
    @ExceptionHandler(FileUploadException.class)
    public ResponseEntity<String> handleFileUploadException(FileUploadException e){
        return ResponseEntity.badRequest().body(e.getMessage());
    }
    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<String> handleAccessDeniedException(AccessDeniedException e){
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(e.getMessage());
    }
    @ExceptionHandler(DownloadException.class)
    public ResponseEntity<String> handleDownloadException(DownloadException e){
        return ResponseEntity.badRequest().body(e.getMessage());
    }
    @ExceptionHandler(DownloaderUnavailableException.class)
    public ResponseEntity<String> handleDownloaderUnavailableException(DownloaderUnavailableException e){
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(e.getMessage());
    }
    @ExceptionHandler(VaultException.class)
    public ResponseEntity<String> handleVaultException(VaultException e){
        return ResponseEntity.badRequest().body(e.getMessage());
    }
    @ExceptionHandler(StorageFileNotFoundException.class)
    public ResponseEntity<String> handleStorageFileNotFoundException(StorageFileNotFoundException e){
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body("Файл не найден");
    }
    @ExceptionHandler(SubscriptionException.class)
    public ResponseEntity<String> handleSubscriptionException(SubscriptionException e){
        return ResponseEntity.badRequest().body(e.getMessage());
    }
}
