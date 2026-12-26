package Tpu_8K31.uploadingfiles.storage;

// Итог сохранения/сжатия файла в хранилище:
// originalSize — исходный размер (то, что видит пользователь и что уходит в трафик),
// storedSize — сколько байт реально занимает файл на диске (в контейнере FTC1).
public record StoredFileInfo(long originalSize, long storedSize, boolean compressed) {
}
