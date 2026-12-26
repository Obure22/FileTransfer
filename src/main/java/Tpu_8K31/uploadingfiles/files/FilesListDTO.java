package Tpu_8K31.uploadingfiles.files;

import java.time.LocalDateTime;

// Краткая информация о файле для списка и страницы файла.
// hasPassword — задан ли пароль для скачивания по публичной ссылке,
// maxDownloads — лимит скачиваний по ссылкам (null — без ограничений),
// downloadCount — сколько раз файл уже скачали по публичным ссылкам,
// storedSize — сколько байт файл занимает на диске после сжатия FTC1
// (null — для старых файлов, загруженных до появления сжатия).
public record FilesListDTO(
        Long id,
        String filename,
        long size,
        Long storedSize,
        LocalDateTime deleteAt,
        boolean hasPassword,
        Integer maxDownloads,
        long downloadCount
) { }
