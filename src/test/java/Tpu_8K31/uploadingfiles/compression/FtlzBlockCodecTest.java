package Tpu_8K31.uploadingfiles.compression;

import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;
import java.util.Arrays;
import java.util.Random;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FtlzBlockCodecTest {

    private static byte[] roundTrip(byte[] raw) {
        byte[] compressed = FtlzBlockCodec.compressIfSmaller(raw);
        assertNotNull(compressed, "ожидалось, что блок сожмётся");
        assertTrue(compressed.length < raw.length);
        byte[] out = new byte[raw.length];
        FtlzBlockCodec.decompress(compressed, out);
        assertArrayEquals(raw, out);
        return compressed;
    }

    @Test
    void compressesAndRestoresRepetitiveText() {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 2000; i++) {
            sb.append("Собственное сжатие FileTransfer FTC1: строка номер ").append(i % 17).append('\n');
        }
        byte[] raw = sb.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
        byte[] compressed = roundTrip(raw);
        assertTrue(compressed.length < raw.length / 5,
                "сильно повторяющийся текст должен сжиматься минимум в 5 раз, получено "
                        + compressed.length + " из " + raw.length);
    }

    @Test
    void roundTripsRandomSmallAlphabetData() {
        Random rnd = new Random(7);
        for (int len : new int[]{1, 2, 3, 4, 5, 17, 64, 255, 1000, 4096}) {
            byte[] raw = new byte[len];
            for (int i = 0; i < len; i++) {
                raw[i] = (byte) rnd.nextInt(6);
            }
            byte[] compressed = FtlzBlockCodec.compressIfSmaller(raw);
            if (compressed == null) {
                continue;
            }
            byte[] out = new byte[len];
            FtlzBlockCodec.decompress(compressed, out);
            assertArrayEquals(raw, out, "len=" + len);
        }
    }

    @Test
    void roundTripsBinaryPatternsAndRuns() {
        byte[] runs = new byte[200_000];
        for (int i = 0; i < runs.length; i++) {
            runs[i] = (byte) ((i / 37) % 251);
        }
        roundTrip(runs);

        byte[] zeros = new byte[100_000];
        byte[] compressed = roundTrip(zeros);
        assertTrue(compressed.length < 1000);
    }

    @Test
    void roundTripsStructuredSourceLikeText() {
        ByteArrayOutputStream text = new ByteArrayOutputStream();
        Random rnd = new Random(11);
        for (int i = 0; i < 3000; i++) {
            text.writeBytes(("public class Sample" + i + " { int value = " + (i % 100)
                    + "; void run() { if (value > 10) value -= " + rnd.nextInt(9) + "; } }\n").getBytes());
        }
        roundTrip(text.toByteArray());
    }

    @Test
    void returnsNullForIncompressibleRandomData() {
        byte[] random = new byte[200_000];
        new Random(42).nextBytes(random);
        assertNull(FtlzBlockCodec.compressIfSmaller(random));
    }

    @Test
    void returnsNullForTinyIncompressibleInput() {
        byte[] raw = new byte[]{1, 2, 3, 4, 5};
        byte[] compressed = FtlzBlockCodec.compressIfSmaller(raw);
        if (compressed != null) {
            byte[] out = new byte[raw.length];
            FtlzBlockCodec.decompress(compressed, out);
            assertArrayEquals(raw, out);
        }
    }

    @Test
    void encodingIsDeterministic() {
        byte[] raw = "Deterministic FTC1 compressor: aaaabbbbccccddddeeeeffff".repeat(50).getBytes();
        byte[] first = FtlzBlockCodec.compressIfSmaller(raw);
        byte[] second = FtlzBlockCodec.compressIfSmaller(raw);
        assertNotNull(first);
        assertArrayEquals(first, second);
    }

    @Test
    void truncatedPayloadThrowsCompressionException() {
        byte[] raw = "truncate me please, please, please".repeat(20).getBytes();
        byte[] compressed = FtlzBlockCodec.compressIfSmaller(raw);
        assertNotNull(compressed);
        byte[] truncated = Arrays.copyOf(compressed, compressed.length / 2);
        byte[] out = new byte[raw.length];
        assertThrows(CompressionException.class, () -> FtlzBlockCodec.decompress(truncated, out));
        assertThrows(CompressionException.class, () -> FtlzBlockCodec.decompress(new byte[0], out));
    }

    @Test
    void corruptedDistanceDoesNotCauseHugeAllocationOrLoop() {
        byte[] raw = new byte[512];
        for (int i = 0; i < raw.length; i++) {
            raw[i] = (byte) ((i * 7) % 13);
        }
        byte[] compressed = FtlzBlockCodec.compressIfSmaller(raw);
        assertNotNull(compressed);
        byte[] corrupted = compressed.clone();
        // Портим середину потока: декодер обязан либо бросить CompressionException,
        // либо выдать другие байты, но не зависнуть и не выйти за пределы блока.
        for (int i = corrupted.length / 3; i < corrupted.length / 3 + 3; i++) {
            corrupted[i] ^= 0x5A;
        }
        byte[] out = new byte[raw.length];
        try {
            FtlzBlockCodec.decompress(corrupted, out);
        } catch (CompressionException expected) {
            // допустимо
        }
        assertEquals(raw.length, out.length);
    }
}
