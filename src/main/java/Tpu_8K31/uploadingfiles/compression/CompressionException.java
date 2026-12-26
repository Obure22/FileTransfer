package Tpu_8K31.uploadingfiles.compression;

// Ошибка формата/целостности собственного сжатого формата FTC1.
// Бросается при повреждённом заголовке, блоке или несовпадении контрольной суммы.
public class CompressionException extends RuntimeException {

    public CompressionException(String message) {
        super(message);
    }

    public CompressionException(String message, Throwable cause) {
        super(message, cause);
    }
}
