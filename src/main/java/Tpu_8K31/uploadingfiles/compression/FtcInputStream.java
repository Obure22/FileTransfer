package Tpu_8K31.uploadingfiles.compression;

import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.util.Objects;

/**
 * Поток чтения, прозрачно распаковывающий контейнер FTC1.
 * Декодирует по одному блоку (в памяти максимум один распакованный и один
 * сжатый блок); каждый блок проверяется по CRC32C, заголовок — по своему CRC.
 */
public final class FtcInputStream extends InputStream {

    private final InputStream in;
    private final FtcFormat.Header header;
    private final long totalBlocks;
    private final byte[] blockHeaderBuf = new byte[FtcFormat.BLOCK_HEADER_SIZE];

    private long blocksDone;
    private byte[] block = new byte[0];
    private int blockPos;
    private boolean closed;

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
            in.close();
        }
    }

    private boolean ensureBlock() throws IOException {
        if (blockPos < block.length) {
            return true;
        }
        if (blocksDone >= totalBlocks) {
            return false;
        }
        decodeNextBlock();
        return true;
    }

    private void decodeNextBlock() throws IOException {
        readFully(in, blockHeaderBuf, 0, FtcFormat.BLOCK_HEADER_SIZE);
        ByteBuffer bh = ByteBuffer.wrap(blockHeaderBuf);
        int mode = bh.get() & 0xFF;
        int compressedLen = bh.getInt();
        int rawLen = bh.getInt();
        int expectedCrc = bh.getInt();

        long remaining = header.originalSize() - blocksDone * (long) header.blockSize();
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

        byte[] payload = new byte[compressedLen];
        readFully(in, payload, 0, compressedLen);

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

        block = out;
        blockPos = 0;
        blocksDone++;
    }

    private void ensureOpen() throws IOException {
        if (closed) {
            throw new IOException("Поток закрыт");
        }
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
}
