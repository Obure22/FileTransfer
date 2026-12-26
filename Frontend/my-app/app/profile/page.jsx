'use client';

import { useCallback, useEffect, useState } from "react";
import { apiFetch, API_URL } from "@/lib/api";
import { formatDate, formatTraffic } from "@/lib/format";
import { useToast } from "@/app/Toast";

export default function ProfilePage() {
    const showToast = useToast();
    const [user, setUser] = useState(null);
    const [subscription, setSubscription] = useState(null);
    const [plans, setPlans] = useState([]);
    const [extensionToken, setExtensionToken] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [buyingPlan, setBuyingPlan] = useState(null);

    useEffect(() => {
        let cancelled = false;
        Promise.all([
            apiFetch("/api/users/me").then((res) => (res.ok ? res.json() : null)),
            apiFetch("/api/subscription").then((res) => (res.ok ? res.json() : null)),
            apiFetch("/api/subscription/plans").then((res) => (res.ok ? res.json() : [])),
            apiFetch("/api/extension/token").then((res) => (res.ok ? res.json() : null)),
        ])
            .then(([userData, subscriptionData, plansData, tokenData]) => {
                if (cancelled) return;
                if (userData) {
                    setUser(userData);
                } else {
                    setError("Не удалось загрузить профиль");
                }
                setSubscription(subscriptionData);
                setPlans(Array.isArray(plansData) ? plansData : []);
                setExtensionToken(tokenData?.token || "");
                setLoading(false);
            })
            .catch(() => {
                if (!cancelled) {
                    setError("Сервер недоступен");
                    setLoading(false);
                }
            });
        return () => { cancelled = true; };
    }, []);

    const buyPlan = useCallback(async (planId) => {
        if (buyingPlan) return;
        setBuyingPlan(planId);
        try {
            const response = await apiFetch("/api/subscription/purchase", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ plan: planId }),
            });
            if (!response.ok) {
                showToast((await response.text()) || "Не удалось оформить подписку", "error");
                return;
            }
            const data = await response.json();
            setSubscription(data);
            window.dispatchEvent(new Event("subscription:changed"));
            showToast(`Тариф «${data.planName}» активен`);
        } catch {
            showToast("Сервер недоступен", "error");
        } finally {
            setBuyingPlan(null);
        }
    }, [buyingPlan, showToast]);

    async function copyExtensionToken() {
        if (!extensionToken) return;
        try {
            await navigator.clipboard.writeText(extensionToken);
            showToast("Токен скопирован");
        } catch {
            showToast("Не удалось скопировать токен — выделите его вручную", "error");
        }
    }

    if (loading) return <main><p className="empty-state">Загрузка…</p></main>;
    if (!user) return <main><p className="form-error" role="alert">{error || "Не удалось загрузить профиль"}</p></main>;

    const used = subscription?.trafficUsedBytes ?? 0;
    const quota = subscription?.trafficQuotaBytes ?? 1;
    const percent = quota > 0 ? Math.min(100, Math.max(0, (used / quota) * 100)) : 0;
    const paidPlans = plans.filter((plan) => plan.priceRubPerMonth > 0);

    return (
        <main>
            <div className="page-head">
                <h1>Профиль</h1>
                <p className="page-subtitle">Данные аккаунта, подписка и лимиты.</p>
            </div>

            <section className="profile-section">
                <div className="section-head">
                    <h2>Аккаунт</h2>
                </div>
                <dl className="profile-list">
                    <div className="profile-row">
                        <dt>Логин</dt>
                        <dd>{user.username}</dd>
                    </div>
                    <div className="profile-row">
                        <dt>Почта</dt>
                        <dd>{user.email}</dd>
                    </div>
                </dl>
            </section>

            {subscription && (
                <section className="profile-section">
                    <div className="section-head">
                        <h2>Подписка и лимиты</h2>
                        <span className={`plan-badge${subscription.plan === "FREE" ? "" : " plan-badge-paid"}`}>
                            {subscription.planName}
                        </span>
                    </div>

                    <div className="subscription-card">
                        <div className="traffic-head">
                            <span className="traffic-label">Трафик за сутки</span>
                            <span className="traffic-value">
                                {formatTraffic(used)} из {formatTraffic(quota)}
                                <span className="traffic-remaining"> · осталось {formatTraffic(subscription.trafficRemainingBytes)}</span>
                            </span>
                        </div>
                        <div
                            className={`traffic-bar${subscription.throttled ? " traffic-bar-low" : ""}`}
                            role="progressbar"
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={Math.round(percent)}
                            aria-label="Израсходованный трафик за сутки"
                        >
                            <span className="traffic-bar-fill" style={{ width: `${percent}%` }} />
                        </div>
                        <p className="traffic-note">
                            {subscription.throttled
                                ? `Лимит исчерпан — скорость скачивания ограничена до ${formatTraffic(subscription.slowSpeedBytesPerSecond)}/с. Лимит обновится ${formatDate(subscription.trafficResetAt)}.`
                                : `После исчерпания лимита скорость скачивания снижается до ${formatTraffic(subscription.slowSpeedBytesPerSecond)}/с. Лимит обновится ${formatDate(subscription.trafficResetAt)}.`}
                        </p>
                    </div>

                    <dl className="profile-list">
                        <div className="profile-row">
                            <dt>Тариф</dt>
                            <dd>
                                {subscription.planName}
                                {subscription.expiresAt
                                    ? ` — действует до ${formatDate(subscription.expiresAt)}`
                                    : " — бесплатный, без срока действия"}
                            </dd>
                        </div>
                        <div className="profile-row">
                            <dt>Размер файла</dt>
                            <dd>до {formatTraffic(subscription.maxFileSizeBytes)}</dd>
                        </div>
                        <div className="profile-row">
                            <dt>Количество файлов</dt>
                            <dd>{subscription.fileCount} из {subscription.maxFiles}</dd>
                        </div>
                        <div className="profile-row">
                            <dt>Трафик в сутки</dt>
                            <dd>{formatTraffic(quota)} на обычной скорости</dd>
                        </div>
                        <div className="profile-row">
                            <dt>После лимита</dt>
                            <dd>скорость {formatTraffic(subscription.slowSpeedBytesPerSecond)}/с</dd>
                        </div>
                    </dl>
                </section>
            )}

            {paidPlans.length > 0 && (
                <section className="profile-section">
                    <div className="section-head">
                        <h2>Подписки</h2>
                        <span className="count-badge">повышают лимиты</span>
                    </div>
                    <div className="plan-grid">
                        {paidPlans.map((plan) => {
                            const current = subscription?.plan === plan.id;
                            return (
                                <article key={plan.id} className={`plan-card${current ? " plan-card-current" : ""}`}>
                                    <div className="plan-card-head">
                                        <h3 className="plan-name">{plan.name}</h3>
                                        {current && <span className="plan-current-mark">текущий</span>}
                                    </div>
                                    <p className="plan-price">
                                        {plan.priceRubPerMonth.toLocaleString("ru-RU")} ₽
                                        <span className="plan-price-period"> / 30 дней</span>
                                    </p>
                                    <ul className="plan-limits">
                                        <li>Файл до {formatTraffic(plan.maxFileSizeBytes)}</li>
                                        <li>До {plan.maxFiles} файлов</li>
                                        <li>{formatTraffic(plan.trafficQuotaBytes)} трафика в сутки</li>
                                        <li>После лимита — {formatTraffic(plan.slowSpeedBytesPerSecond)}/с</li>
                                    </ul>
                                    <button
                                        type="button"
                                        className={current ? "btn-secondary" : ""}
                                        disabled={buyingPlan !== null}
                                        onClick={() => buyPlan(plan.id)}
                                    >
                                        {buyingPlan === plan.id
                                            ? "Оформление…"
                                            : current
                                                ? "Продлить на 30 дней"
                                                : `Оформить ${plan.name}`}
                                    </button>
                                </article>
                            );
                        })}
                    </div>
                    <p className="plan-footnote">
                        Оплата демонстрационная: подписка активируется сразу на 30 дней, повторное оформление продлевает срок.
                    </p>
                </section>
            )}

            <section className="profile-section">
                <div className="section-head">
                    <h2>Расширение для браузера</h2>
                    <span className="count-badge">Chrome и Edge</span>
                </div>
                <div className="extension-card">
                    <p className="extension-intro">
                        Скачивайте файлы с любых сайтов через FileTransfer. Откройте расширение на нужной
                        странице, выберите кнопку скачивания — файл скачает наш сервер, и он появится
                        в «Моих файлах».
                    </p>
                    <div className="extension-actions">
                        <a className="btn" href="/filetransfer-extension.zip" download>
                            Скачать расширение (.zip)
                        </a>
                    </div>
                    <ol className="extension-steps">
                        <li>Распакуйте скачанный архив в отдельную папку.</li>
                        <li>
                            Откройте <code>chrome://extensions</code> или <code>edge://extensions</code> и
                            включите «Режим разработчика».
                        </li>
                        <li>Нажмите «Загрузить распакованное расширение» и выберите папку с расширением.</li>
                        <li>Скопируйте токен ниже, откройте расширение и вставьте его в поле «Токен из профиля».</li>
                    </ol>
                    <div className="extension-token">
                        <label className="extension-token-label" htmlFor="extension-token">
                            Токен для расширения
                        </label>
                        <div className="extension-token-row">
                            <input
                                id="extension-token"
                                className="extension-token-input"
                                type="text"
                                readOnly
                                value={extensionToken}
                                placeholder={extensionToken ? "" : "Загрузка…"}
                                onFocus={(e) => e.target.select()}
                            />
                            <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={copyExtensionToken}
                                disabled={!extensionToken}
                            >
                                Копировать
                            </button>
                        </div>
                        <p className="extension-note">
                            Адрес API в настройках расширения: <code>{API_URL}</code>, адрес сайта —{" "}
                            <code>http://localhost:3000</code>. Токен действует 1 год и даёт доступ только
                            к запуску и отмене скачиваний.
                        </p>
                    </div>
                </div>
            </section>
        </main>
    );
}
