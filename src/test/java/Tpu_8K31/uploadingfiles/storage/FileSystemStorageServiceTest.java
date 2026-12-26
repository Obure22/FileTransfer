package Tpu_8K31.uploadingfiles.storage;

import Tpu_8K31.uploadingfiles.compression.FtcFormat;
import Tpu_8K31.uploadingfiles.subscription.ThrottledResource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.converter.ResourceHttpMessageConverter;
import org.springframework.mock.http.MockHttpOutputMessage;
import org.springframework.mock.web.MockMultipartFile;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Random;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FileSystemStorageServiceTest {

    @TempDir
    Path dir;

    private FileSystemStorageService storage;

    @BeforeEach
    void setUp() {
        StorageProperties properties = new StorageProperties();
        properties.setLocation(dir.toString());
        storage = new FileSystemStorageService(properties);
        storage.init();
    }

    @Test
    void uploadIsStoredAsFtcContainerAndServedBackAsOriginal() throws IOException {
        byte[] original = "FileTransfer: собственное сжатие пользовательских файлов.\n"
                .repeat(500).getBytes(StandardCharsets.UTF_8);
        MockMultipartFile multipart = new MockMultipartFile("file", "notes.txt",
                "text/plain", original);

        StoredFileInfo info = storage.store(multipart, "uuid-1");
        assertTrue(info.compressed());
        assertEquals(original.length, info.originalSize());
        assertTrue(info.storedSize() < original.length, "текст должен сжаться");
        assertEquals(info.storedSize(), Files.size(dir.resolve("uuid-1")));

        byte[] onDisk = Files.readAllBytes(dir.resolve("uuid-1"));
        assertTrue(FtcFormat.hasMagic(onDisk, onDisk.length), "на диске должен лежать контейнер FTC1");

        Resource resource = storage.loadAsResource("uuid-1");
        assertTrue(resource instanceof FtcResource);
        FtcResource ftcResource = (FtcResource) resource;
        assertTrue(ftcResource.isCompressed());
        assertEquals(original.length, resource.contentLength());
        try (InputStream in = resource.getInputStream()) {
            assertArrayEquals(original, in.readAllBytes());
        }
        // Повторное открытие ресурса тоже работает (поток переоткрывается по требованию)
        try (InputStream in = resource.getInputStream()) {
            assertArrayEquals(original, in.readAllBytes());
        }
    }

    @Test
    void resourceHttpMessageConverterUsesOriginalContentLength() throws IOException {
        byte[] original = "HTTP Content-Length must be the original size, not compressed. "
                .repeat(300).getBytes(StandardCharsets.UTF_8);
        MockMultipartFile multipart = new MockMultipartFile("file", "http.txt", "text/plain", original);
        StoredFileInfo info = storage.store(multipart, "uuid-http");
        assertTrue(info.storedSize() < original.length);

        Resource resource = storage.loadAsResource("uuid-http");
        ResourceHttpMessageConverter converter = new ResourceHttpMessageConverter();
        MockHttpOutputMessage output = new MockHttpOutputMessage();
        converter.write(resource, MediaType.APPLICATION_OCTET_STREAM, output);

        assertEquals(String.valueOf(original.length),
                output.getHeaders().getFirst(HttpHeaders.CONTENT_LENGTH));
        assertArrayEquals(original, output.getBodyAsBytes());
    }

    @Test
    void throttledResourceWrapsDecompressingResource() throws IOException {
        byte[] original = "throttled download through FTC1 ".repeat(300).getBytes(StandardCharsets.UTF_8);
        MockMultipartFile multipart = new MockMultipartFile("file", "t.txt", "text/plain", original);
        storage.store(multipart, "uuid-throttle");

        Resource decompressed = storage.loadAsResource("uuid-throttle");
        Resource throttled = new ThrottledResource(decompressed, 1024L * 1024 * 1024);
        assertEquals(original.length, throttled.contentLength());
        try (InputStream in = throttled.getInputStream()) {
            assertArrayEquals(original, in.readAllBytes());
        }
    }

    @Test
    void zipUploadRoundTripsAndDoesNotExpandMuch() throws IOException {
        byte[] zip = new byte[150_000];
        new Random(3).nextBytes(zip);
        // Сделаем псевдо-zip: сигнатура PK + случайные данные (как уже сжатый архив)
        zip[0] = 'P';
        zip[1] = 'K';
        zip[2] = 3;
        zip[3] = 4;
        MockMultipartFile multipart = new MockMultipartFile("file", "archive.zip", "application/zip", zip);

        StoredFileInfo info = storage.store(multipart, "uuid-zip");
        assertEquals(zip.length, info.originalSize());
        assertTrue(info.storedSize() <= zip.length + FtcFormat.HEADER_SIZE + 4L * FtcFormat.BLOCK_HEADER_SIZE,
                "несжимаемый zip не должен заметно увеличиваться: " + info.storedSize());
        assertTrue(FtcFormat.hasMagic(Files.readAllBytes(dir.resolve("uuid-zip")), 4));

        try (InputStream in = storage.loadAsResource("uuid-zip").getInputStream()) {
            assertArrayEquals(zip, in.readAllBytes());
        }
    }

    @Test
    void emptyFileIsRejected() {
        MockMultipartFile empty = new MockMultipartFile("file", "empty.txt", "text/plain", new byte[0]);
        assertThrows(StorageException.class, () -> storage.store(empty, "uuid-empty"));
        assertEquals(0, dir.toFile().listFiles().length, "после ошибки не должно оставаться временных файлов");
    }

    @Test
    void legacyRawFileIsServedAsIs() throws IOException {
        byte[] raw = "старый файл, загруженный до появления сжатия".getBytes(StandardCharsets.UTF_8);
        Files.write(dir.resolve("uuid-legacy"), raw);

        Resource resource = storage.loadAsResource("uuid-legacy");
        assertTrue(resource instanceof FtcResource);
        assertFalse(((FtcResource) resource).isCompressed());
        assertEquals(raw.length, resource.contentLength());
        try (InputStream in = resource.getInputStream()) {
            assertArrayEquals(raw, in.readAllBytes());
        }
    }

    @Test
    void compressStoredCompressesRawFileInPlaceAndIsIdempotent() throws IOException {
        byte[] raw = "Скачанный downloader-ом файл: сжимаем в фоне.\n".repeat(400).getBytes(StandardCharsets.UTF_8);
        Files.write(dir.resolve("uuid-downloaded"), raw);

        StoredFileInfo first = storage.compressStored("uuid-downloaded");
        assertTrue(first.compressed());
        assertEquals(raw.length, first.originalSize());
        assertTrue(first.storedSize() < raw.length);
        assertTrue(FtcFormat.hasMagic(Files.readAllBytes(dir.resolve("uuid-downloaded")), 4));

        StoredFileInfo second = storage.compressStored("uuid-downloaded");
        assertEquals(first.originalSize(), second.originalSize());
        assertEquals(first.storedSize(), second.storedSize());
        assertEquals(first.storedSize(), Files.size(dir.resolve("uuid-downloaded")),
                "повторное сжатие не должно перепаковывать уже сжатый файл");

        try (InputStream in = storage.loadAsResource("uuid-downloaded").getInputStream()) {
            assertArrayEquals(raw, in.readAllBytes());
        }
    }

    @Test
    void compressStoredOnAlreadyFtcFileReturnsExistingInfo() throws IOException {
        byte[] original = "уже сжатый при загрузке файл ".repeat(200).getBytes(StandardCharsets.UTF_8);
        MockMultipartFile multipart = new MockMultipartFile("file", "a.txt", "text/plain", original);
        StoredFileInfo uploaded = storage.store(multipart, "uuid-uploaded");
        StoredFileInfo compressedAgain = storage.compressStored("uuid-uploaded");
        assertEquals(uploaded.originalSize(), compressedAgain.originalSize());
        assertEquals(uploaded.storedSize(), compressedAgain.storedSize());
        assertEquals(uploaded.storedSize(), Files.size(dir.resolve("uuid-uploaded")));
    }

    @Test
    void compressStoredRejectsMissingFile() {
        assertThrows(StorageException.class, () -> storage.compressStored("missing-uuid"));
    }

    @Test
    void tempFilesAreCleanedAfterStore() throws IOException {
        MockMultipartFile multipart = new MockMultipartFile("file", "x.txt", "text/plain",
                "temp cleanup test".repeat(100).getBytes(StandardCharsets.UTF_8));
        storage.store(multipart, "uuid-clean");
        try (Stream<Path> entries = Files.list(dir)) {
            assertEquals(1, entries.count(), "в каталоге должен остаться только итоговый файл");
        }
    }

    @Test
    void deleteRemovesStoredContainer() throws IOException {
        MockMultipartFile multipart = new MockMultipartFile("file", "d.txt", "text/plain",
                "delete me".repeat(100).getBytes(StandardCharsets.UTF_8));
        storage.store(multipart, "uuid-del");
        assertTrue(Files.exists(dir.resolve("uuid-del")));
        storage.delete("uuid-del");
        assertFalse(Files.exists(dir.resolve("uuid-del")));
    }

    @Test
    void pathTraversalNamesAreRejected() {
        assertThrows(StorageException.class, () -> storage.delete("../escape"));
        assertThrows(StorageException.class, () -> storage.loadAsResource("../escape"));
    }

    @Test
    void storedContainerIsSmallerForLogsAndText() throws IOException {
        StringBuilder logs = new StringBuilder();
        for (int i = 0; i < 20_000; i++) {
            logs.append("2026-12-26 12:00:").append(String.format("%02d", i % 60))
                    .append(" INFO  [file-service] uploaded file id=").append(i % 1000)
                    .append(" status=OK bytes=").append(1024 + (i % 7) * 256).append('\n');
        }
        byte[] original = logs.toString().getBytes(StandardCharsets.UTF_8);
        StoredFileInfo info = storage.store(
                new MockMultipartFile("file", "app.log", "text/plain", original), "uuid-log");
        assertTrue(info.storedSize() < original.length / 5,
                "логи должны сжиматься минимум в 5 раз: " + info.storedSize() + " из " + original.length);
    }
}
