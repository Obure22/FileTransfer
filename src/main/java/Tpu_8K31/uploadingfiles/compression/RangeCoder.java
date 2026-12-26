package Tpu_8K31.uploadingfiles.compression;

import java.io.IOException;
import java.io.OutputStream;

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
        java.util.Arrays.fill(probs, PROB_TOTAL / 2);
        return probs;
    }

    static final class Encoder {
        private final OutputStream out;
        private long low = 0L;
        private long range = 0xFFFFFFFFL;
        private int cacheByte = 0;
        private long cacheSize = 1L;

        Encoder(OutputStream out) {
            this.out = out;
        }

        void encodeBit(int[] probs, int index, int bit) throws IOException {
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

        void encodeDirectBits(long value, int count) throws IOException {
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

        private void shiftLow() throws IOException {
            long low32 = low & 0xFFFFFFFFL;
            if ((low >>> 32) != 0 || low32 < 0xFF000000L) {
                int temp = cacheByte;
                do {
                    out.write(temp + (int) (low >>> 32));
                    temp = 0xFF;
                } while (--cacheSize != 0);
                cacheByte = (int) ((low32 >>> 24) & 0xFF);
            }
            cacheSize++;
            low = (low32 & 0x00FFFFFFL) << 8;
        }

        void finish() throws IOException {
            for (int i = 0; i < 5; i++) {
                shiftLow();
            }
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
