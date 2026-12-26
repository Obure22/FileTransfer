package Tpu_8K31.uploadingfiles.compression;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;

/**
 * Потоковый контейнер FTC1: запись (сжатие в файл) и чтение заголовка.
 *
 * Сжатие идёт потоково, блок за блоком: в памяти одновременно только один
 * исходный блок (по умолчанию 4 МБ) и один сжатый блок, поэтому файлы до
 * 2 ГБ обрабатываются с ограниченной памятью. Заголовок с исходным размером
 * дописывается в начало файла после завершения (RandomAccessFile).
 */
public final class FtcContainer {

    private FtcContainer() {
    }

    public record CompressionResult(long originalSize, long storedSize) {
    }

    public static CompressionResult compress(InputStream in, Path destination) throws IOException {
        return compress(in, destination, FtcFormat.DEFAULT_BLOCK_SIZE);
    }

    public static CompressionResult compress(InputStream in, Path destination, int blockSize) throws IOException {
        if (blockSize < FtcFormat.MIN_BLOCK_SIZE || blockSize > FtcFormat.MAX_BLOCK_SIZE) {
            throw new IllegalArgumentException("Недопустимый размер блока FTC1: " + blockSize);
        }
        Path abs = destination.toAbsolutePath();
        if (abs.getParent() != null) {
            Files.createDirectories(abs.getParent());
        }
        long originalSize = 0L;
        try (RandomAccessFile raf = new RandomAccessFile(abs.toFile(), "rw")) {
            raf.setLength(0L);
            raf.write(new byte[FtcFormat.HEADER_SIZE]); // место под заголовок

            byte[] block = new byte[blockSize];
            byte[] ioBuf = new byte[Math.min(64 * 1024, blockSize)];
            int filled = 0;
            int read;
            while ((read = in.read(ioBuf)) != -1) {
                if (read == 0) {
                    continue;
                }
                int off = 0;
                while (off < read) {
                    int take = Math.min(blockSize - filled, read - off);
                    System.arraycopy(ioBuf, off, block, filled, take);
                    filled += take;
                    off += take;
                    originalSize += take;
                    if (filled == blockSize) {
                        writeBlock(raf, block, filled);
                        filled = 0;
                    }
                }
            }
            if (filled > 0) {
                writeBlock(raf, block, filled);
            }
            long storedSize = raf.getFilePointer();
            raf.seek(0L);
            raf.write(buildHeader(originalSize, blockSize));
            raf.setLength(storedSize);
            return new CompressionResult(originalSize, storedSize);
        }
    }

    private static void writeBlock(RandomAccessFile raf, byte[] block, int length) throws IOException {
        byte[] raw = length == block.length ? block : Arrays.copyOf(block, length);
        int crc = FtcFormat.crc32c(raw, 0, length);
        byte[] payload = FtlzBlockCodec.compressIfSmaller(raw);
        int mode;
        if (payload == null) {
            mode = FtcFormat.MODE_STORED;
            payload = raw;
        } else {
            mode = FtcFormat.MODE_FTLZ;
        }
        ByteBuffer header = ByteBuffer.allocate(FtcFormat.BLOCK_HEADER_SIZE);
        header.put((byte) mode);
        header.putInt(payload.length);
        header.putInt(length);
        header.putInt(crc);
        raf.write(header.array());
        raf.write(payload);
    }

    private static byte[] buildHeader(long originalSize, int blockSize) {
        ByteBuffer buf = ByteBuffer.allocate(FtcFormat.HEADER_SIZE);
        buf.put(FtcFormat.MAGIC);
        buf.put((byte) FtcFormat.VERSION);
        buf.put((byte) 0); // flags
        buf.putShort((short) 0); // reserved
        buf.putLong(originalSize);
        buf.putInt(blockSize);
        byte[] header = buf.array();
        int crc = FtcFormat.crc32c(header, 0, FtcFormat.headerCrcOffset());
        ByteBuffer.wrap(header, FtcFormat.headerCrcOffset(), 4).putInt(crc);
        return header;
    }

    /**
     * Читает заголовок FTC1 из потока, поддерживающего mark/reset, и возвращает
     * поток в исходную позицию. Возвращает null, если поток не начинается с FTC1
     * (например, это старый несжатый файл, загруженный до появления формата).
     */
    public static FtcFormat.Header tryReadHeader(InputStream in) throws IOException {
        if (!in.markSupported()) {
            throw new IllegalArgumentException("Поток должен поддерживать mark/reset");
        }
        in.mark(FtcFormat.HEADER_SIZE);
        byte[] head = in.readNBytes(FtcFormat.HEADER_SIZE);
        in.reset();
        if (head.length < FtcFormat.MAGIC.length || !FtcFormat.hasMagic(head, head.length)) {
            return null;
        }
        if (head.length < FtcFormat.HEADER_SIZE) {
            throw new CompressionException("Повреждённый заголовок FTC1: файл слишком короткий");
        }
        return parseHeader(head);
    }

    public static FtcFormat.Header tryReadHeader(Path path) throws IOException {
        try (InputStream in = new BufferedInputStream(Files.newInputStream(path))) {
            return tryReadHeader(in);
        }
    }

    public static boolean isFtcFile(Path path) throws IOException {
        return tryReadHeader(path) != null;
    }

    public static FtcFormat.Header readHeaderStrict(InputStream in) throws IOException {
        byte[] head = in.readNBytes(FtcFormat.HEADER_SIZE);
        if (head.length < FtcFormat.HEADER_SIZE || !FtcFormat.hasMagic(head, head.length)) {
            throw new CompressionException("Поток не является файлом FTC1");
        }
        return parseHeader(head);
    }

    private static FtcFormat.Header parseHeader(byte[] header) {
        ByteBuffer buf = ByteBuffer.wrap(header);
        buf.position(4);
        int version = buf.get() & 0xFF;
        int flags = buf.get() & 0xFF;
        buf.getShort(); // reserved
        long originalSize = buf.getLong();
        int blockSize = buf.getInt();
        int storedCrc = buf.getInt();
        int actualCrc = FtcFormat.crc32c(header, 0, FtcFormat.headerCrcOffset());
        if (version != FtcFormat.VERSION) {
            throw new CompressionException("Неподдерживаемая версия FTC1: " + version);
        }
        if (flags != 0) {
            throw new CompressionException("Неподдерживаемые флаги FTC1: " + flags);
        }
        if (originalSize < 0) {
            throw new CompressionException("Повреждённый заголовок FTC1: отрицательный размер");
        }
        if (blockSize < FtcFormat.MIN_BLOCK_SIZE || blockSize > FtcFormat.MAX_BLOCK_SIZE) {
            throw new CompressionException("Повреждённый заголовок FTC1: недопустимый размер блока");
        }
        if (storedCrc != actualCrc) {
            throw new CompressionException("Повреждённый заголовок FTC1: не совпала контрольная сумма");
        }
        return new FtcFormat.Header(originalSize, blockSize);
    }

    /**
     * Полностью распаковывает поток FTC1 в out. Закрывает входной поток.
     * Возвращает число распакованных байт.
     */
    public static long decompress(InputStream in, OutputStream out) throws IOException {
        try (FtcInputStream ftc = new FtcInputStream(in)) {
            return ftc.transferTo(out);
        }
    }
}
