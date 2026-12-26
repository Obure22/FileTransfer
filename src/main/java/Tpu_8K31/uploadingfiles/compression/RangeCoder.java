package Tpu_8K31.uploadingfiles.compression;

import java.util.Arrays;

/**
 * Бинарный адаптивный range-кодер (арифметическое кодирование по битам) —
 * основа собственного блочного кодека FT-LZ.
 *
 * Вероятности хранятся в int[]: значение p — вероятность нулевого бита в шкале
 * 1..2048 (11 бит). После каждого закодированного бита вероятность адаптируется
 * на 1/32 шага к наблюдённому значению. Кодер и декодер полностью симметричны.
 */
final class RangeCoder {

    static final int PROB_BITS = 11;
    static final int PROB_TOTAL = 1 << PROB_BITS; // 2048
    static final int MOVE_BITS = 5;
    static final int TOP = 1 << 24;

    private RangeCoder() {
    }

    static int[] newModel(int size) {
        int[] probs = new int[size];
        Arrays.fill(probs, PROB_TOTAL / 2);
        return probs;
    }

    // Сжатые данные выросли до исходного размера блока — кодирование прекращается,
    // блок сохраняется как STORED. Исключение бросается один раз и без стектрейса.
    static final class LimitExceeded extends RuntimeException {
        LimitExceeded() {
            super(null, null, false, false);
        }
    }

    static final class Encoder {
        private final int limit;
        private byte[] buf;
        private int len;
        private long low = 0L;
        private long range = 0xFFFFFFFFL;
        private int cacheByte = 0;
        private long cacheSize = 1L;

        Encoder(int initialCapacity, int limit) {
            this.limit = limit;
            this.buf = new byte[Math.max(16, Math.min(initialCapacity, limit))];
        }

        // Собственный буфер вместо synchronized ByteArrayOutputStream: в горячем цикле
        // один короткий байтовый поток без блокировок и виртуальных вызовов.
        private void putByte(int b) {
            if (len >= limit) {
                throw new LimitExceeded();
            }
            if (len == buf.length) {
                buf = Arrays.copyOf(buf, Math.min(limit, buf.length * 2));
            }
            buf[len++] = (byte) b;
        }

        void encodeBit(int[] probs, int index, int bit) {
            int p = probs[index];
            long bound = (range >>> PROB_BITS) * p;
            if (bit == 0) {
                range = bound;
                probs[index] = p + ((PROB_TOTAL - p) >>> MOVE_BITS);
            } else {
                low += bound;
                range -= bound;
                probs[index] = p - (p >>> MOVE_BITS);
            }
            while (range < TOP) {
                range <<= 8;
                shiftLow();
            }
        }

        void encodeDirectBits(long value, int count) {
            for (int i = count - 1; i >= 0; i--) {
                range >>>= 1;
                if (((value >>> i) & 1L) != 0) {
                    low += range;
                }
                if (range < TOP) {
                    range <<= 8;
                    shiftLow();
                }
            }
        }

        private void shiftLow() {
            long low32 = low & 0xFFFFFFFFL;
            if ((low >>> 32) != 0 || low32 < 0xFF000000L) {
                int temp = cacheByte;
                do {
                    putByte(temp + (int) (low >>> 32));
                    temp = 0xFF;
                } while (--cacheSize != 0);
                cacheByte = (int) ((low32 >>> 24) & 0xFF);
            }
            cacheSize++;
            low = (low32 & 0x00FFFFFFL) << 8;
        }

        void finish() {
            for (int i = 0; i < 5; i++) {
                shiftLow();
            }
        }

        byte[] toByteArray() {
            return Arrays.copyOf(buf, len);
        }
    }

    static final class Decoder {
        private final byte[] data;
        private final int end;
        private int pos;
        private long range = 0xFFFFFFFFL;
        private long code = 0L;

        Decoder(byte[] data, int offset, int length) {
            this.data = data;
            this.pos = offset;
            this.end = offset + length;
            for (int i = 0; i < 5; i++) {
                code = (code << 8) | readByte();
            }
        }

        private int readByte() {
            if (pos >= end) {
                throw new CompressionException("Повреждённый сжатый блок: неожиданный конец данных");
            }
            return data[pos++] & 0xFF;
        }

        int decodeBit(int[] probs, int index) {
            int p = probs[index];
            long bound = (range >>> PROB_BITS) * p;
            int bit;
            if (code < bound) {
                range = bound;
                probs[index] = p + ((PROB_TOTAL - p) >>> MOVE_BITS);
                bit = 0;
            } else {
                range -= bound;
                code -= bound;
                probs[index] = p - (p >>> MOVE_BITS);
                bit = 1;
            }
            while (range < TOP) {
                range <<= 8;
                code = (code << 8) | readByte();
            }
            return bit;
        }

        long decodeDirectBits(int count) {
            long result = 0L;
            for (int i = 0; i < count; i++) {
                range >>>= 1;
                long bit = 0L;
                if (code >= range) {
                    code -= range;
                    bit = 1L;
                }
                result = (result << 1) | bit;
                if (range < TOP) {
                    range <<= 8;
                    code = (code << 8) | readByte();
                }
            }
            return result;
        }
    }
}
