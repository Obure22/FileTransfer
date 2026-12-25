package Tpu_8K31.uploadingfiles.subscription;

import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;

// API подписок: текущее состояние, список тарифов и покупка (демо-оплата).
@RestController
@RequestMapping("/api/subscription")
public class SubscriptionController {

    private final SubscriptionService subscriptionService;

    public SubscriptionController(SubscriptionService subscriptionService) {
        this.subscriptionService = subscriptionService;
    }

    // Текущий тариф, лимиты и остаток трафика (используется в шапке и личном кабинете)
    @GetMapping
    public SubscriptionInfoDTO current(Principal principal) {
        return subscriptionService.getInfo(principal.getName());
    }

    // Все доступные тарифы с лимитами
    @GetMapping("/plans")
    public List<SubscriptionPlanDTO> plans() {
        return subscriptionService.plans();
    }

    // Покупка или продление подписки: { "plan": "PLUS" | "PLUS_PLUS" | "PLUS_PLUS_PLUS" }
    @PostMapping("/purchase")
    public SubscriptionInfoDTO purchase(@RequestBody PurchaseRequest request, Principal principal) {
        subscriptionService.purchase(principal.getName(), request == null ? null : request.plan());
        // Информацию читаем отдельной транзакцией: purchase меняет reference-таблицу users,
        // а getInfo дополнительно считает файлы в распределённой таблице.
        return subscriptionService.getInfo(principal.getName());
    }
}
