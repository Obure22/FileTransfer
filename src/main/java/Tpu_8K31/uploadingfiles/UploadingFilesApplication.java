package Tpu_8K31.uploadingfiles;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;

import Tpu_8K31.uploadingfiles.storage.StorageProperties;
import Tpu_8K31.uploadingfiles.storage.StorageService;
import org.springframework.scheduling.annotation.EnableScheduling;

import java.util.TimeZone;

@SpringBootApplication
@EnableScheduling
@EnableConfigurationProperties(StorageProperties.class)
public class UploadingFilesApplication {

    static void main(String[] args) {
        // Все даты в приложении хранятся и сравниваются в UTC (LocalDateTime).
        // Фронтенд переводит их в локальное время пользователя.
        TimeZone.setDefault(TimeZone.getTimeZone("UTC"));
        SpringApplication.run(UploadingFilesApplication.class, args);
    }

    @Bean
    CommandLineRunner init(StorageService storageService,
                           ApplicationContext context,
                           @Value("${app.schema-init-only:false}") boolean schemaInitOnly) {
        return (args) -> {
            storageService.init();
            if (schemaInitOnly) {
                // Одноразовый режим для job-а инициализации схемы БД: приложение поднимает
                // EntityManagerFactory (Hibernate ddl-auto), готовит каталог хранилища и выходит.
                int exitCode = SpringApplication.exit(context, () -> 0);
                System.exit(exitCode);
            }
        };
    }
}
