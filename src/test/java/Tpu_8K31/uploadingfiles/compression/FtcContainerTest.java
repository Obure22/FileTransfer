package Tpu_8K31.uploadingfiles.compression;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Random;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FtcContainerTest {

    @TempDir
    Path dir;

    private byte[] roundTrip(byte[] data, int blockSize) throws IOException {
        Path file = dir.resolve("roundtrip.ftc");
        FtcContainer.CompressionResult result;
        try (InputStream in = new ByteArrayInputStream(data)) {
            result = FtcContainer.compress(in, file, blockSize);
        }
        assertEquals(data.length, result.originalSize());
        assertEquals(Files.size(file), result.storedSize());

        FtcFormat.Header header = FtcContainer.tryReadHeader(file);
        assertNotNull(header);
        assertEquals(data.length, header.originalSize());
        assertEquals(blockSize, header.blockSize());

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        long unpacked;
        try (InputStream in = Files.newInputStream(file)) {
            unpacked = FtcContainer.decompress(in, out);
        }
        assertEquals(data.length, unpacked);
        assertArrayEquals(data, out.toByteArray());
        assertTrue(Files.exists(file));
        return Files.readAllBytes(file);
    }

    @Test
    void emptyFileIsJustHeader() throws IOException {
        byte[] stored = roundTrip(new byte[0], 1024);
        assertEquals(FtcFormat.HEADER_SIZE, stored.length);
        assertTrue(FtcFormat.hasMagic(stored, stored.length));
    }

    @Test
    void singleByteAndShortText() throws IOException {
        roundTrip(new byte[]{42}, 1024);
        roundTrip("hello FTC1".getBytes(StandardCharsets.UTF_8), 1024);
    }

    @Test
    void multiBlockTextWithExactAndPartialLastBlock() throws IOException {
        byte[] text = "FileTransfer custom compression block test. ".repeat(400)
                .getBytes(StandardCharsets.UTF_8);
        for (int blockSize : new int[]{64, 1024, 4096}) {
            roundTrip(text, blockSize);
        }
        // Ровно кратный размер блока (без «хвостового» блока)
        byte[] exact = new byte[4096];
        Arrays.fill(exact, (byte) 'A');
        roundTrip(exact, 1024);
    }

    @Test
    void largeTextWithinDefaultBlockAndMoreThanOneBlock() throws IOException {
        byte[] chunk = "Собственное сжатие файлов FTC1 — потоковый блочный контейнер.\n"
                .getBytes(StandardCharsets.UTF_8);
        ByteArrayOutputStream sb = new ByteArrayOutputStream();
        while (sb.size() < FtcFormat.DEFAULT_BLOCK_SIZE + 50_000) {
            sb.writeBytes(chunk);
        }
        byte[] data = sb.toByteArray();
        byte[] stored = roundTrip(data, FtcFormat.DEFAULT_BLOCK_SIZE);
        assertTrue(stored.length < data.length / 50,
                "повторяющийся текст должен сжаться очень сильно: " + stored.length + " из " + data.length);
        assertEquals(2, new FtcFormat.Header(data.length, FtcFormat.DEFAULT_BLOCK_SIZE).blockCount());
    }

    @Test
    void incompressibleRandomBlockIsStoredWithoutBlowingUp() throws IOException {
        int blockSize = 65536;
        byte[] random = new byte[blockSize * 2 + 500];
        new Random(42).nextBytes(random);
        byte[] stored = roundTrip(random, blockSize);

        long blocks = (random.length + blockSize - 1) / blockSize;
        long expected = FtcFormat.HEADER_SIZE + blocks * FtcFormat.BLOCK_HEADER_SIZE + random.length;
        assertEquals(expected, stored.length, "несжимаемые блоки должны лежать как STORED без роста данных");
        // Первый байт заголовка первого блока — режим STORED
        assertEquals(FtcFormat.MODE_STORED, stored[FtcFormat.HEADER_SIZE]);
    }

    @Test
    void alreadyCompressedZipIsAcceptedAndNeverBloats() throws IOException {
        ByteArrayOutputStream zipBytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(zipBytes)) {
            zip.putNextEntry(new ZipEntry("readme.txt"));
            zip.write("inside zip: FileTransfer archive payload ".repeat(300).getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
            zip.putNextEntry(new ZipEntry("data.bin"));
            byte[] rnd = new byte[70_000];
            new Random(5).nextBytes(rnd);
            zip.write(rnd);
            zip.closeEntry();
        }
        byte[] zipData = zipBytes.toByteArray();
        byte[] stored = roundTrip(zipData, 65536);
        long maxOverhead = FtcFormat.HEADER_SIZE + 2L * FtcFormat.BLOCK_HEADER_SIZE;
        assertTrue(stored.length <= zipData.length + maxOverhead,
                "загрузка zip не должна заметно увеличивать размер: было " + zipData.length
                        + ", стало " + stored.length);
    }

    @Test
    void legacyRawFileIsNotRecognizedAsFtc() throws IOException {
        Path raw = dir.resolve("legacy");
        byte[] data = "обычный сырой файл без сжатия".getBytes(StandardCharsets.UTF_8);
        Files.write(raw, data);
        assertNull(FtcContainer.tryReadHeader(raw));
        assertFalse(FtcContainer.isFtcFile(raw));
        // файл из одних «нулей»/мусора тоже не FTC и читается tryReadHeader как null
        Files.write(raw, new byte[3]);
        assertNull(FtcContainer.tryReadHeader(raw));
    }

    @Test
    void corruptedBlockFailsChecksum() throws IOException {
        byte[] data = "checksum must catch this corruption ".repeat(100).getBytes(StandardCharsets.UTF_8);
        Path file = dir.resolve("corrupt.ftc");
        try (InputStream in = new ByteArrayInputStream(data)) {
            FtcContainer.compress(in, file, 1024);
        }
        byte[] bytes = Files.readAllBytes(file);
        // Портим байт внутри полезной нагрузки первого блока
        int payloadOffset = FtcFormat.HEADER_SIZE + FtcFormat.BLOCK_HEADER_SIZE + 5;
        bytes[payloadOffset] ^= 0x01;
        Files.write(file, bytes);
        assertThrows(CompressionException.class, () -> {
            try (InputStream in = Files.newInputStream(file); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                FtcContainer.decompress(in, out);
            }
        });
    }

    @Test
    void corruptedHeaderFailsValidation() throws IOException {
        byte[] data = "header validation".repeat(50).getBytes(StandardCharsets.UTF_8);
        Path file = dir.resolve("header.ftc");
        try (InputStream in = new ByteArrayInputStream(data)) {
            FtcContainer.compress(in, file, 1024);
        }
        byte[] bytes = Files.readAllBytes(file);
        bytes[8] ^= 0x7F; // портим originalSize, CRC заголовка не совпадёт
        Files.write(file, bytes);
        assertThrows(CompressionException.class, () -> FtcContainer.tryReadHeader(file));
        assertThrows(CompressionException.class, () -> {
            try (InputStream in = Files.newInputStream(file)) {
                FtcContainer.decompress(in, new ByteArrayOutputStream());
            }
        });
    }

    @Test
    void truncatedFileFailsWithCompressionException() throws IOException {
        byte[] data = "truncation test ".repeat(300).getBytes(StandardCharsets.UTF_8);
        Path file = dir.resolve("trunc.ftc");
        try (InputStream in = new ByteArrayInputStream(data)) {
            FtcContainer.compress(in, file, 1024);
        }
        byte[] bytes = Files.readAllBytes(file);
        Files.write(file, Arrays.copyOf(bytes, bytes.length - 7));
        assertThrows(CompressionException.class, () -> {
            try (InputStream in = Files.newInputStream(file)) {
                FtcContainer.decompress(in, new ByteArrayOutputStream());
            }
        });
    }

    @Test
    void ftcInputStreamSupportsBulkReadsAndSkip() throws IOException {
        byte[] data = new byte[5000];
        for (int i = 0; i < data.length; i++) {
            data[i] = (byte) ('a' + (i % 26));
        }
        Path file = dir.resolve("stream.ftc");
        try (InputStream in = new ByteArrayInputStream(data)) {
            FtcContainer.compress(in, file, 512);
        }
        try (FtcInputStream in = new FtcInputStream(Files.newInputStream(file))) {
            assertEquals(data.length, in.header().originalSize());
            byte[] first = new byte[100];
            assertEquals(100, in.read(first));
            assertArrayEquals(Arrays.copyOf(data, 100), first);
            assertEquals(700, in.skip(700));
            byte[] rest = in.readAllBytes();
            assertArrayEquals(Arrays.copyOfRange(data, 800, data.length), rest);
            assertEquals(-1, in.read());
        }
    }

    @Test
    void headerBlockCountDoesNotOverflowForHugeOriginalSize() {
        FtcFormat.Header header = new FtcFormat.Header(Long.MAX_VALUE, FtcFormat.DEFAULT_BLOCK_SIZE);
        long expected = Long.MAX_VALUE / FtcFormat.DEFAULT_BLOCK_SIZE + 1;
        assertEquals(expected, header.blockCount());
        assertTrue(header.blockCount() > 0);
    }

    @Test
    void parallelCompressionIsDeterministicAcrossManyBlocks() throws IOException {
        // Чередуем сжимаемые и несжимаемые блоки, чтобы задачи завершались в разном порядке:
        // файл всё равно должен побайтно совпадать при повторном сжатии.
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        Random random = new Random(1234);
        for (int i = 0; i < 24; i++) {
            if (i % 3 == 1) {
                byte[] noise = new byte[3000];
                random.nextBytes(noise);
                data.writeBytes(noise);
            } else {
                data.writeBytes(("Блок " + i + ": FileTransfer FTC1 повторяющийся текст. ".repeat(60))
                        .getBytes(StandardCharsets.UTF_8));
            }
        }
        byte[] input = data.toByteArray();
        Path first = dir.resolve("first.ftc");
        Path second = dir.resolve("second.ftc");
        try (InputStream in = new ByteArrayInputStream(input)) {
            FtcContainer.compress(in, first, 1024);
        }
        try (InputStream in = new ByteArrayInputStream(input)) {
            FtcContainer.compress(in, second, 1024);
        }
        assertArrayEquals(Files.readAllBytes(first), Files.readAllBytes(second));

        ByteArrayOutputStream restored = new ByteArrayOutputStream();
        try (InputStream in = Files.newInputStream(second)) {
            assertEquals(input.length, FtcContainer.decompress(in, restored));
        }
        assertArrayEquals(input, restored.toByteArray());
    }

    @Test
    void multiBlockStreamCanBeClosedAfterReadingOnlyPrefix() throws IOException {
        byte[] data = "частичное чтение многоблочного потока FTC1. ".repeat(500)
                .getBytes(StandardCharsets.UTF_8);
        Path file = dir.resolve("partial.ftc");
        try (InputStream in = new ByteArrayInputStream(data)) {
            FtcContainer.compress(in, file, 1024);
        }
        try (FtcInputStream in = new FtcInputStream(Files.newInputStream(file))) {
            byte[] prefix = new byte[100];
            assertEquals(100, in.read(prefix));
            assertArrayEquals(Arrays.copyOf(data, 100), prefix);
            // закрываем, не дочитав до конца: фоновый префетчер должен корректно остановиться
        }
        try (InputStream in = Files.newInputStream(file)) {
            ByteArrayOutputStream restored = new ByteArrayOutputStream();
            assertEquals(data.length, FtcContainer.decompress(in, restored));
            assertArrayEquals(data, restored.toByteArray());
        }
    }
}
