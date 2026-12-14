package Tpu_8K31.uploadingfiles.vault;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;

// API менеджера паролей. Все методы требуют авторизации; доступ только к своим записям.
@RestController
@RequestMapping("/api/vault")
public class VaultController {

    private final VaultService vaultService;

    public VaultController(VaultService vaultService) {
        this.vaultService = vaultService;
    }

    // Список записей без паролей
    @GetMapping
    public List<VaultEntryDTO> list(Principal principal) {
        return vaultService.list(principal.getName());
    }

    // Создать запись
    @PostMapping
    public VaultEntryDTO create(@RequestBody VaultEntryRequest request, Principal principal) {
        return vaultService.create(principal.getName(), request);
    }

    // Обновить запись (пустой password — оставить прежний)
    @PutMapping("/{entryId}")
    public VaultEntryDTO update(
            @PathVariable Long entryId,
            @RequestBody VaultEntryRequest request,
            Principal principal
    ) {
        return vaultService.update(principal.getName(), entryId, request);
    }

    // Удалить запись
    @DeleteMapping("/{entryId}")
    public ResponseEntity<Void> delete(@PathVariable Long entryId, Principal principal) {
        vaultService.delete(principal.getName(), entryId);
        return ResponseEntity.noContent().build();
    }

    // Получить расшифрованный пароль (только владелец, ответ не кешируется)
    @GetMapping("/{entryId}/password")
    public ResponseEntity<VaultRevealedPassword> revealPassword(@PathVariable Long entryId, Principal principal) {
        String password = vaultService.revealPassword(principal.getName(), entryId);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .header(HttpHeaders.PRAGMA, "no-cache")
                .body(new VaultRevealedPassword(password));
    }
}
