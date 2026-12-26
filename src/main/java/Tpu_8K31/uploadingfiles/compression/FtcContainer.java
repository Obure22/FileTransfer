package Tpu_8K31.uploadingfiles.compression;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Потоковый контейнер FTC1: запись (сжатие в файл) и чтение заголовка.
 *
 * Сжатие идёт потоково, блок за блоком. Блоки независимы, поэтому на машинах
 * с несколькими ядрами они сжимаются параллельно (до 4 потоков), а записываются
 * строго в исходном порядке — результат побайтно совпадает с однопоточным.
 * Число блоков «в работе» ограничено числом потоков, поэтому память остаётся
 * предсказуемой: на блок 4 МБ приходится около 25 МБ временных буферов.
 * Заголовок с исходным размером дописывается в начало файла после завершения
 * (RandomAccessFile). Файлы до 2 ГБ обрабатываются с ограниченной памятью.
 */
public final class FtcContainer {

    // Больше 4 потоков не даёт выигрыша на реальных дисках и только раздувает
    // память (у каждого блока свой буфер и таблица цепочек prev).
    private static final int MAX_WORKERS = 4;
    private static final int WORKERS = Math.max(1,
            Math.min(Runtime.getRuntime().availableProcessors(), MAX_WORKERS));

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

            if (WORKERS > 1) {
                originalSize = compressParallel(in, raf, blockSize);
            } else {
                originalSize = compressSequential(in, raf, blockSize);
            }
            long storedSize = raf.getFilePointer();
            raf.seek(0L);
            raf.write(buildHeader(originalSize, blockSize));
            raf.setLength(storedSize);
            return new CompressionResult(originalSize, storedSize);
        }
    }

    private static long compressSequential(InputStream in, RandomAccessFile raf, int blockSize) throws IOException {
        long originalSize = 0L;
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
        return originalSize;
    }

    private static long compressParallel(InputStream in, RandomAccessFile raf, int blockSize) throws IOException {
        long originalSize = 0L;
        ArrayDeque<Future<BlockResult>> pending = new ArrayDeque<>();
        byte[] ioBuf = new byte[Math.min(64 * 1024, blockSize)];
        byte[] block = new byte[blockSize];
        int filled = 0;
        int read;
        try {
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
                        // Полный блок передаём в пул целиком; следующий читаем в новый буфер.
                        byte[] raw = block;
                        block = new byte[blockSize];
                        filled = 0;
                        submitBlock(pending, raf, raw);
                    }
                }
            }
            if (filled > 0) {
                submitBlock(pending, raf, Arrays.copyOf(block, filled));
            }
            while (!pending.isEmpty()) {
                writeResult(raf, await(pending));
            }
        } catch (IOException | RuntimeException e) {
            for (Future<BlockResult> future : pending) {
                future.cancel(true);
            }
            throw e;
        }
        return originalSize;
    }

    // Не даём копиться блокам в памяти: перед постановкой нового ждём самый старый
    // и сразу пишем его — порядок блоков в файле сохраняется.
    private static void submitBlock(ArrayDeque<Future<BlockResult>> pending, RandomAccessFile raf, byte[] raw)
            throws IOException {
        if (pending.size() >= WORKERS) {
            writeResult(raf, await(pending));
        }
        pending.addLast(CompressionPool.EXECUTOR.submit(() -> compressBlock(raw)));
    }

    private static BlockResult await(ArrayDeque<Future<BlockResult>> pending) throws IOException {
        Future<BlockResult> future = pending.removeFirst();
        try {
            return future.get();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Сжатие FTC1 прервано", e);
        } catch (ExecutionException e) {
            Throwable cause = e.getCause();
            if (cause instanceof RuntimeException runtime) {
                throw runtime;
            }
            if (cause instanceof Error error) {
                throw error;
            }
            throw new IOException("Не удалось сжать блок FTC1", cause);
        }
    }

    private record BlockResult(int mode, byte[] payload, int rawLength, int crc) {
    }

    private static BlockResult compressBlock(byte[] raw) {
        int crc = FtcFormat.crc32c(raw, 0, raw.length);
        byte[] payload = FtlzBlockCodec.compressIfSmaller(raw);
        int mode;
        if (payload == null) {
            mode = FtcFormat.MODE_STORED;
            payload = raw;
        } else {
            mode = FtcFormat.MODE_FTLZ;
        }
        return new BlockResult(mode, payload, raw.length, crc);
    }

    private static void writeBlock(RandomAccessFile raf, byte[] block, int length) throws IOException {
        byte[] raw = length == block.length ? block : Arrays.copyOf(block, length);
        writeResult(raf, compressBlock(raw));
    }

    private static void writeResult(RandomAccessFile raf, BlockResult result) throws IOException {
        ByteBuffer header = ByteBuffer.allocate(FtcFormat.BLOCK_HEADER_SIZE);
        header.put((byte) result.mode);
        header.putInt(result.payload.length);
        header.putInt(result.rawLength);
        header.putInt(result.crc);
        raf.write(header.array());
        raf.write(result.payload);
    }

    // Пул потоков-демонов общий на процесс: задачи короткие и независимые, а
    // разделяемый пул не плодит потоки при множестве одновременных загрузок.
    private static final class CompressionPool {
        private static final AtomicInteger THREAD_IDS = new AtomicInteger();
        static final ExecutorService EXECUTOR = Executors.newFixedThreadPool(WORKERS, runnable -> {
            Thread thread = new Thread(runnable, "ftc-compress-" + THREAD_IDS.incrementAndGet());
            thread.setDaemon(true);
            return thread;
        });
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
