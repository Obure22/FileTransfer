package Tpu_8K31.uploadingfiles.downloads;

public class DownloaderUnavailableException extends RuntimeException {
    public DownloaderUnavailableException(String message) {
        super(message);
    }

    public DownloaderUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
