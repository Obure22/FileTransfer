package Tpu_8K31.uploadingfiles.compression;

import java.util.zip.CRC32C;

/**
 * Описание собственного формата сжатия FTC1 (FileTransfer Compression, версия 1).
 *
 * Формат — потоковый блочный контейнер:
 *
 * Заголовок (24 байта, big-endian):
 *   0..3   магические байты "FTC1"
 *   4      версия формата (1)
 *   5      флаги (0)
 *   6..7   резерв (0)
 *   8..15  исходный размер файла в байтах (long)
 *   16..19 размер блока (int)
 *   20..23 CRC32C первых 20 байт заголовка
 *
 * Далее идут блоки (по размеру блока, последний может быть короче):
 *   1 байт  режим блока: 0 — STORED (байты как есть), 1 — FT-LZ (собственный LZ77 + range-кодер)
 *   4 байта длина полезной нагрузки блока (сжатых данных)
 *   4 байта исходная длина блока
 *   4 байта CRC32C исходных (распакованных) байт блока
 *   полезная нагрузка
 *
 * Количество блоков однозначно определяется исходным размером и размером блока,
 * поэтому отдельного маркера конца нет. Сжатый блок никогда не бывает длиннее
 * исходного: если FT-LZ не дал выигрыша, блок сохраняется как STORED, поэтому
 * уже сжатые файлы (zip, jpg, mp4 и т.п.) не раздуваются (накладные расходы —
 * только заголовки контейнера и блоков).
 */
public final class FtcFormat {

    public static final byte[] MAGIC = {'F', 'T', 'C', '1'};
    public static final int VERSION = 1;
    public static final int HEADER_SIZE = 24;
    public static final int BLOCK_HEADER_SIZE = 13;
    public static final int DEFAULT_BLOCK_SIZE = 4 * 1024 * 1024;
    public static final int MIN_BLOCK_SIZE = 64;
    public static final int MAX_BLOCK_SIZE = 64 * 1024 * 1024;

    public static final int MODE_STORED = 0;
    public static final int MODE_FTLZ = 1;

    private static final int HEADER_CRC_OFFSET = HEADER_SIZE - 4;

    private FtcFormat() {
    }

    public record Header(long originalSize, int blockSize) {
        public long blockCount() {
            if (originalSize <= 0) {
                return 0L;
            }
            // Без (originalSize + blockSize - 1): при originalSize около Long.MAX_VALUE
            // такое сложение переполнилось бы и дало отрицательное число блоков.
            return originalSize / blockSize + (originalSize % blockSize == 0 ? 0L : 1L);
        }
    }

    public static int crc32c(byte[] data, int offset, int length) throws CompressionException {
        if (length == 0) {
            return 0;
        }
        CRC32C crc = new CRC32C();
        crc.update(data, offset, length);
        return (int) crc.getValue();
    }

    public static boolean hasMagic(byte[] data, int length) {
        if (length < MAGIC.length) {
            return false;
        }
        for (int i = 0; i < MAGIC.length; i++) {
            if (data[i] != MAGIC[i]) {
                return false;
            }
        }
        return true;
    }

    public static int headerCrcOffset() {
        return HEADER_CRC_OFFSET;
    }
}
