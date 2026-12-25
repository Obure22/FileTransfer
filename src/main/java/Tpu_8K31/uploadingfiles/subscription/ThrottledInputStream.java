package Tpu_8K31.uploadingfiles.subscription;

import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.TimeUnit;

// Поток с ограничением скорости чтения: после каждого прочитанного блока выдерживает
// паузу, чтобы средняя скорость не превышала bytesPerSecond.
public class ThrottledInputStream extends FilterInputStream {

    private final long bytesPerSecond;
    private long startedNanos = -1L;
    private long totalRead = 0L;

    public ThrottledInputStream(InputStream in, long bytesPerSecond) {
        super(in);
        if (bytesPerSecond <= 0) {
            throw new IllegalArgumentException("bytesPerSecond must be positive");
        }
        this.bytesPerSecond = bytesPerSecond;
    }

    @Override
    public int read() throws IOException {
        int value = super.read();
        if (value != -1) {
            pace(1);
        }
        return value;
    }

    @Override
    public int read(byte[] buffer, int offset, int length) throws IOException {
        int count = super.read(buffer, offset, length);
        if (count > 0) {
            pace(count);
        }
        return count;
    }

    private void pace(int bytes) throws IOException {
        if (startedNanos < 0) {
            startedNanos = System.nanoTime();
        }
        totalRead += bytes;
        long expectedNanos = (long) (totalRead / (double) bytesPerSecond * 1_000_000_000L);
        long waitNanos = expectedNanos - (System.nanoTime() - startedNanos);
        if (waitNanos > 0) {
            try {
                TimeUnit.NANOSECONDS.sleep(waitNanos);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IOException("Загрузка прервана", e);
            }
        }
    }
}
