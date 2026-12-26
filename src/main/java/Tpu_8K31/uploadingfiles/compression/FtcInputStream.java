package Tpu_8K31.uploadingfiles.compression;

import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.util.Objects;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Поток чтения, прозрачно распаковывающий контейнер FTC1.
 *
 * Блоки декодируются в порядке следования; каждый блок проверяется по CRC32C,
 * заголовок — по своему CRC. Для много-блочных файлов на машинах с несколькими
 * ядрами чтение и декодирование идут на опережение (до 2 блоков вперёд) в общем
 * пуле потоков-демонов: потребитель получает блоки строго по порядку, а ошибки
 * повреждённых блоков всплывают ровно на том блоке, где они есть. В памяти при
 * этом не больше текущего блока и двух блоков предвыборки.
 */
public final class FtcInputStream extends InputStream {

    private static final int MAX_DECODE_WORKERS = 4;
    private static final int DECODE_WORKERS = Math.max(1,
            Math.min(Runtime.getRuntime().availableProcessors(), MAX_DECODE_WORKERS));
    // Сколько блоков декодируется/лежит готовыми впереди текущего.
    private static final int PREFETCH_BLOCKS = 2;

    private final InputStream in;
    private final FtcFormat.Header header;
    private final long totalBlocks;
    private final byte[] blockHeaderBuf = new byte[FtcFormat.BLOCK_HEADER_SIZE];

    private long blocksDone;
    private byte[] block = new byte[0];
    private int blockPos;
    private volatile boolean closed;

    private boolean prefetchStarted;
    private BlockingQueue<Object> prefetched;
    private Thread prefetcher;
    private volatile Throwable failure;

    public FtcInputStream(InputStream in) throws IOException {
        this.in = in;
        this.header = FtcContainer.readHeaderStrict(in);
        this.totalBlocks = header.blockCount();
    }

    public FtcFormat.Header header() {
        return header;
    }

    @Override
    public int read() throws IOException {
        ensureOpen();
        if (!ensureBlock()) {
            return -1;
        }
        return block[blockPos++] & 0xFF;
    }

    @Override
    public int read(byte[] b, int off, int len) throws IOException {
        Objects.checkFromIndexSize(off, len, b.length);
        ensureOpen();
        if (len == 0) {
            return 0;
        }
        if (!ensureBlock()) {
            return -1;
        }
        int take = Math.min(len, block.length - blockPos);
        System.arraycopy(block, blockPos, b, off, take);
        blockPos += take;
        return take;
    }

    @Override
    public long skip(long n) throws IOException {
        ensureOpen();
        if (n <= 0) {
            return 0L;
        }
        long skipped = 0L;
        while (skipped < n) {
            if (!ensureBlock()) {
                break;
            }
            int take = (int) Math.min(block.length - blockPos, n - skipped);
            blockPos += take;
            skipped += take;
        }
        return skipped;
    }

    @Override
    public int available() throws IOException {
        ensureOpen();
        return block.length - blockPos;
    }

    @Override
    public void close() throws IOException {
        if (!closed) {
            closed = true;
            Thread thread = prefetcher;
            if (thread != null) {
                thread.interrupt();
            }
            BlockingQueue<Object> queue = prefetched;
            if (queue != null) {
                Object item;
                while ((item = queue.poll()) != null) {
                    if (item instanceof Future<?> future) {
                        future.cancel(false);
                    }
                }
            }
            in.close();
        }
    }

    private boolean ensureBlock() throws IOException {
        if (blockPos < block.length) {
            return true;
        }
        if (failure != null) {
            throw asIOException(failure);
        }
        if (blocksDone >= totalBlocks) {
            return false;
        }
        if (DECODE_WORKERS > 1 && totalBlocks > 1) {
            if (!prefetchStarted) {
                startPrefetcher();
            }
            takePrefetched();
        } else {
            decodeNextBlock();
        }
        return true;
    }

    private void startPrefetcher() {
        prefetched = new ArrayBlockingQueue<>(PREFETCH_BLOCKS);
        prefetchStarted = true;
        Thread thread = new Thread(this::runPrefetcher, "ftc-decode-" + DecodePool.THREAD_IDS.incrementAndGet());
        thread.setDaemon(true);
        prefetcher = thread;
        thread.start();
    }

    // Читает блоки из потока последовательно и отдаёт их на декодирование в пул;
    // готовые Future складываются в очередь в том же порядке, в каком блоки шли в файле.
    private void runPrefetcher() {
        try {
            long blockIndex = 0;
            while (blockIndex < totalBlocks && !closed) {
                BlockHeader bh = readBlockHeader(in, blockHeaderBuf, header, blockIndex);
                byte[] payload = new byte[bh.compressedLen];
                readFully(in, payload, 0, bh.compressedLen);
                Future<byte[]> future = DecodePool.EXECUTOR.submit(
                        () -> decodeBlock(bh.mode, payload, bh.rawLen, bh.expectedCrc));
                if (closed) {
                    future.cancel(false);
                    break;
                }
                prefetched.put(future);
                blockIndex++;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Throwable t) {
            if (!closed) {
                try {
                    prefetched.put(new Failure(t));
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }
        }
    }

    @SuppressWarnings("unchecked")
    private void takePrefetched() throws IOException {
        Object item;
        try {
            item = prefetched.take();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Чтение FTC1 прервано", e);
        }
        if (item instanceof Failure failed) {
            failure = failed.cause;
            throw asIOException(failed.cause);
        }
        Future<byte[]> future = (Future<byte[]>) item;
        byte[] out;
        try {
            out = future.get();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Чтение FTC1 прервано", e);
        } catch (ExecutionException e) {
            Throwable cause = e.getCause() != null ? e.getCause() : e;
            failure = cause;
            throw asIOException(cause);
        }
        block = out;
        blockPos = 0;
        blocksDone++;
    }

    // Синхронный путь для одноблочных файлов и однопоточных машин.
    private void decodeNextBlock() throws IOException {
        BlockHeader bh = readBlockHeader(in, blockHeaderBuf, header, blocksDone);
        byte[] payload = new byte[bh.compressedLen];
        readFully(in, payload, 0, bh.compressedLen);
        block = decodeBlock(bh.mode, payload, bh.rawLen, bh.expectedCrc);
        blockPos = 0;
        blocksDone++;
    }

    private record BlockHeader(int mode, int compressedLen, int rawLen, int expectedCrc) {
    }

    private record Failure(Throwable cause) {
    }

    private static BlockHeader readBlockHeader(InputStream in, byte[] headerBuf, FtcFormat.Header header,
                                               long blockIndex) throws IOException {
        readFully(in, headerBuf, 0, FtcFormat.BLOCK_HEADER_SIZE);
        ByteBuffer bh = ByteBuffer.wrap(headerBuf);
        int mode = bh.get() & 0xFF;
        int compressedLen = bh.getInt();
        int rawLen = bh.getInt();
        int expectedCrc = bh.getInt();

        long remaining = header.originalSize() - blockIndex * (long) header.blockSize();
        int expectedRawLen = (int) Math.min((long) header.blockSize(), remaining);
        if (rawLen != expectedRawLen) {
            throw new CompressionException("Повреждённый блок FTC1: неверная исходная длина");
        }
        if (mode != FtcFormat.MODE_STORED && mode != FtcFormat.MODE_FTLZ) {
            throw new CompressionException("Повреждённый блок FTC1: неизвестный режим " + mode);
        }
        if (compressedLen < 0 || compressedLen > rawLen) {
            throw new CompressionException("Повреждённый блок FTC1: неверная длина данных");
        }
        if (mode == FtcFormat.MODE_STORED && compressedLen != rawLen) {
            throw new CompressionException("Повреждённый блок FTC1: длина STORED-блока не совпадает");
        }
        if (mode == FtcFormat.MODE_FTLZ && compressedLen >= rawLen) {
            throw new CompressionException("Повреждённый блок FTC1: сжатый блок не меньше исходного");
        }
        return new BlockHeader(mode, compressedLen, rawLen, expectedCrc);
    }

    private static byte[] decodeBlock(int mode, byte[] payload, int rawLen, int expectedCrc) {
        byte[] out = new byte[rawLen];
        if (mode == FtcFormat.MODE_STORED) {
            System.arraycopy(payload, 0, out, 0, rawLen);
        } else {
            FtlzBlockCodec.decompress(payload, out);
        }
        int actualCrc = FtcFormat.crc32c(out, 0, rawLen);
        if (actualCrc != expectedCrc) {
            throw new CompressionException("Повреждённые данные FTC1: не совпала контрольная сумма блока");
        }
        return out;
    }

    private void ensureOpen() throws IOException {
        if (closed) {
            throw new IOException("Поток закрыт");
        }
    }

    private static IOException asIOException(Throwable t) {
        if (t instanceof RuntimeException runtime) {
            throw runtime;
        }
        if (t instanceof Error error) {
            throw error;
        }
        if (t instanceof IOException io) {
            return io;
        }
        return new IOException("Ошибка распаковки FTC1", t);
    }

    private static void readFully(InputStream in, byte[] buf, int off, int len) throws IOException {
        int done = 0;
        while (done < len) {
            int read = in.read(buf, off + done, len - done);
            if (read < 0) {
                throw new CompressionException("Неожиданный конец файла FTC1");
            }
            if (read == 0) {
                int single = in.read();
                if (single < 0) {
                    throw new CompressionException("Неожиданный конец файла FTC1");
                }
                buf[off + done++] = (byte) single;
            } else {
                done += read;
            }
        }
    }

    private static final class DecodePool {
        private static final AtomicInteger THREAD_IDS = new AtomicInteger();
        static final ExecutorService EXECUTOR = Executors.newFixedThreadPool(DECODE_WORKERS, runnable -> {
            Thread thread = new Thread(runnable, "ftc-decode-" + THREAD_IDS.incrementAndGet());
            thread.setDaemon(true);
            return thread;
        });
    }
}
