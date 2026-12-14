package Tpu_8K31.uploadingfiles.files;

// Тело запроса на скачивание по публичной ссылке: пароль нужен, только если файл защищён.
public record ShareDownloadRequest(String password) {
}
