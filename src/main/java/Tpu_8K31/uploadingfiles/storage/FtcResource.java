package Tpu_8K31.uploadingfiles.storage;

import Tpu_8K31.uploadingfiles.compression.FtcContainer;
import Tpu_8K31.uploadingfiles.compression.FtcFormat;
import Tpu_8K31.uploadingfiles.compression.FtcInputStream;
import org.springframework.core.io.AbstractResource;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Resource для файла из хранилища: если файл лежит в собственном формате FTC1,
 * поток прозрачно распаковывается (FtcInputStream), а contentLength() сообщает
 * исходный размер — Spring MVC корректно проставляет Content-Length.
 *
 * Старые файлы, загруженные до появления сжатия (без магических байт FTC1),
 * отдаются как есть.
 */
public final class FtcResource extends AbstractResource {

    private final Path path;
    private final boolean compressed;
    private final long length;
    private final long lastModified;
    private InputStream prefetched;

    public FtcResource(Path path) throws IOException {
        this.path = path;
        this.lastModified = Files.getLastModifiedTime(path).toMillis();
        BufferedInputStream in = new BufferedInputStream(Files.newInputStream(path), 64 * 1024);
        boolean ok = false;
        try {
            FtcFormat.Header header = FtcContainer.tryReadHeader(in);
            this.compressed = header != null;
            this.length = header != null ? header.originalSize() : Files.size(path);
            this.prefetched = in;
            ok = true;
        } finally {
            if (!ok) {
                in.close();
            }
        }
    }

    @Override
    public InputStream getInputStream() throws IOException {
        InputStream in;
        synchronized (this) {
            if (prefetched != null) {
                in = prefetched;
                prefetched = null;
            } else {
                in = new BufferedInputStream(Files.newInputStream(path), 64 * 1024);
                if (compressed && FtcContainer.tryReadHeader(in) == null) {
                    in.close();
                    throw new IOException("Файл больше не в формате FTC1");
                }
            }
        }
        if (compressed) {
            return new FtcInputStream(in);
        }
        return in;
    }

    public boolean isCompressed() {
        return compressed;
    }

    @Override
    public boolean exists() {
        return Files.exists(path);
    }

    @Override
    public boolean isReadable() {
        return Files.isReadable(path);
    }

    @Override
    public long contentLength() {
        return length;
    }

    @Override
    public long lastModified() {
        return lastModified;
    }

    @Override
    public String getFilename() {
        return path.getFileName().toString();
    }

    @Override
    public String getDescription() {
        return "FTC resource [" + path + "]";
    }
}
