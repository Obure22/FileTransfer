package Tpu_8K31.uploadingfiles.files;

import java.time.LocalDateTime;

// Краткая информация о файле для списка и страницы файла.
// hasPassword — задан ли пароль для скачивания по публичной ссылке,
// maxDownloads — лимит скачиваний по ссылкам (null — без ограничений),
// downloadCount — сколько раз файл уже скачали по публичным ссылкам.
public record FilesListDTO(
        Long id,
        String filename,
        long size,
        LocalDateTime deleteAt,
        boolean hasPassword,
        Integer maxDownloads,
        long downloadCount
) { }
