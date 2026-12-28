'use client';

import { useCallback, useEffect, useState } from "react";
import { apiFetch, API_URL } from "@/lib/api";
import { useToast } from "@/app/Toast";
import RichText from "@/app/RichText";
import { useI18n } from "@/app/LanguageProvider";

export default function ProfilePage() {
    const { t, locale, formatDate, formatTraffic, localizeError } = useI18n();
    const showToast = useToast();
    const [user, setUser] = useState(null);
    const [subscription, setSubscription] = useState(null);
    const [plans, setPlans] = useState([]);
    const [extensionToken, setExtensionToken] = useState("");
    const [loading, setLoading] = useState(true);
    const [errorKey, setErrorKey] = useState("");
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
                    setErrorKey("profile.loadFailed");
                }
                setSubscription(subscriptionData);
                setPlans(Array.isArray(plansData) ? plansData : []);
                setExtensionToken(tokenData?.token || "");
                setLoading(false);
            })
            .catch(() => {
                if (!cancelled) {
                    setErrorKey("common.serverUnavailable");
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
                showToast(localizeError(await response.text()) || t("profile.toastPlanFailed"), "error");
                return;
            }
            const data = await response.json();
            setSubscription(data);
            window.dispatchEvent(new Event("subscription:changed"));
            showToast(t("profile.toastPlanActive", { plan: data.planName }));
        } catch {
            showToast(t("common.serverUnavailable"), "error");
        } finally {
            setBuyingPlan(null);
        }
    }, [buyingPlan, showToast, t, localizeError]);

    async function copyExtensionToken() {
        if (!extensionToken) return;
        try {
            await navigator.clipboard.writeText(extensionToken);
            showToast(t("profile.toastTokenCopied"));
        } catch {
            showToast(t("profile.toastTokenCopyFailed"), "error");
        }
    }

    if (loading) return <main><p className="empty-state">{t("common.loading")}</p></main>;
    if (!user) return <main><p className="form-error" role="alert">{t(errorKey || "profile.loadFailed")}</p></main>;

    const used = subscription?.trafficUsedBytes ?? 0;
    const quota = subscription?.trafficQuotaBytes ?? 1;
    const percent = quota > 0 ? Math.min(100, Math.max(0, (used / quota) * 100)) : 0;
    const paidPlans = plans.filter((plan) => plan.priceRubPerMonth > 0);

    return (
        <main>
            <div className="page-head">
                <h1>{t("profile.heading")}</h1>
                <p className="page-subtitle">{t("profile.subtitle")}</p>
            </div>

            <section className="profile-section">
                <div className="section-head">
                    <h2>{t("profile.account")}</h2>
                </div>
                <dl className="profile-list">
                    <div className="profile-row">
                        <dt>{t("profile.login")}</dt>
                        <dd>{user.username}</dd>
                    </div>
                    <div className="profile-row">
                        <dt>{t("profile.email")}</dt>
                        <dd>{user.email}</dd>
                    </div>
                </dl>
            </section>

            {subscription && (
                <section className="profile-section">
                    <div className="section-head">
                        <h2>{t("profile.subscriptionLimits")}</h2>
                        <span className={`plan-badge${subscription.plan === "FREE" ? "" : " plan-badge-paid"}`}>
                            {subscription.planName}
                        </span>
                    </div>

                    <div className="subscription-card">
                        <div className="traffic-head">
                            <span className="traffic-label">{t("profile.trafficPerDay")}</span>
                            <span className="traffic-value">
                                {t("traffic.usedOf", { used: formatTraffic(used), quota: formatTraffic(quota) })}
                                <span className="traffic-remaining">
                                    {t("profile.trafficRemaining", { remaining: formatTraffic(subscription.trafficRemainingBytes) })}
                                </span>
                            </span>
                        </div>
                        <div
                            className={`traffic-bar${subscription.throttled ? " traffic-bar-low" : ""}`}
                            role="progressbar"
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={Math.round(percent)}
                            aria-label={t("profile.trafficAria")}
                        >
                            <span className="traffic-bar-fill" style={{ width: `${percent}%` }} />
                        </div>
                        <p className="traffic-note">
                            {t(subscription.throttled ? "profile.throttledNote" : "profile.normalNote", {
                                speed: formatTraffic(subscription.slowSpeedBytesPerSecond),
                                date: formatDate(subscription.trafficResetAt),
                            })}
                        </p>
                    </div>

                    <dl className="profile-list">
                        <div className="profile-row">
                            <dt>{t("profile.plan")}</dt>
                            <dd>
                                {subscription.planName}
                                {subscription.expiresAt
                                    ? t("profile.planExpires", { date: formatDate(subscription.expiresAt) })
                                    : t("profile.planFree")}
                            </dd>
                        </div>
                        <div className="profile-row">
                            <dt>{t("profile.maxFileSize")}</dt>
                            <dd>{t("profile.maxFileSizeValue", { size: formatTraffic(subscription.maxFileSizeBytes) })}</dd>
                        </div>
                        <div className="profile-row">
                            <dt>{t("profile.fileCount")}</dt>
                            <dd>{t("profile.fileCountValue", { count: subscription.fileCount, max: subscription.maxFiles })}</dd>
                        </div>
                        <div className="profile-row">
                            <dt>{t("profile.trafficPerDayLabel")}</dt>
                            <dd>{t("profile.trafficPerDayValue", { quota: formatTraffic(quota) })}</dd>
                        </div>
                        <div className="profile-row">
                            <dt>{t("profile.afterLimit")}</dt>
                            <dd>{t("profile.afterLimitValue", { speed: formatTraffic(subscription.slowSpeedBytesPerSecond) })}</dd>
                        </div>
                    </dl>
                </section>
            )}

            {paidPlans.length > 0 && (
                <section className="profile-section">
                    <div className="section-head">
                        <h2>{t("profile.plans")}</h2>
                        <span className="count-badge">{t("profile.plansBadge")}</span>
                    </div>
                    <div className="plan-grid">
                        {paidPlans.map((plan) => {
                            const current = subscription?.plan === plan.id;
                            return (
                                <article key={plan.id} className={`plan-card${current ? " plan-card-current" : ""}`}>
                                    <div className="plan-card-head">
                                        <h3 className="plan-name">{plan.name}</h3>
                                        {current && <span className="plan-current-mark">{t("profile.current")}</span>}
                                    </div>
                                    <p className="plan-price">
                                        {plan.priceRubPerMonth.toLocaleString(locale)} ₽
                                        <span className="plan-price-period">{t("profile.pricePeriod")}</span>
                                    </p>
                                    <ul className="plan-limits">
                                        <li>{t("profile.planFileLimit", { size: formatTraffic(plan.maxFileSizeBytes) })}</li>
                                        <li>{t("profile.planFilesLimit", { count: plan.maxFiles })}</li>
                                        <li>{t("profile.planTrafficLimit", { quota: formatTraffic(plan.trafficQuotaBytes) })}</li>
                                        <li>{t("profile.planSpeedLimit", { speed: formatTraffic(plan.slowSpeedBytesPerSecond) })}</li>
                                    </ul>
                                    <button
                                        type="button"
                                        className={current ? "btn-secondary" : ""}
                                        disabled={buyingPlan !== null}
                                        onClick={() => buyPlan(plan.id)}
                                    >
                                        {buyingPlan === plan.id
                                            ? t("profile.buying")
                                            : current
                                                ? t("profile.extend")
                                                : t("profile.buyPlan", { plan: plan.name })}
                                    </button>
                                </article>
                            );
                        })}
                    </div>
                    <p className="plan-footnote">{t("profile.planFootnote")}</p>
                </section>
            )}

            <section className="profile-section">
                <div className="section-head">
                    <h2>{t("profile.extension")}</h2>
                    <span className="count-badge">{t("profile.extensionBrowsers")}</span>
                </div>
                <div className="extension-card">
                    <p className="extension-intro">{t("profile.extensionIntro")}</p>
                    <div className="extension-actions">
                        <a className="btn" href="/filetransfer-extension.zip" download>
                            {t("profile.extensionDownload")}
                        </a>
                    </div>
                    <ol className="extension-steps">
                        <li>{t("profile.extensionStep1")}</li>
                        <li>
                            <RichText
                                text={t("profile.extensionStep2")}
                                values={{
                                    chrome: <code>chrome://extensions</code>,
                                    edge: <code>edge://extensions</code>,
                                }}
                            />
                        </li>
                        <li>{t("profile.extensionStep3")}</li>
                        <li>{t("profile.extensionStep4")}</li>
                    </ol>
                    <div className="extension-token">
                        <label className="extension-token-label" htmlFor="extension-token">
                            {t("profile.extensionTokenLabel")}
                        </label>
                        <div className="extension-token-row">
                            <input
                                id="extension-token"
                                className="extension-token-input"
                                type="text"
                                readOnly
                                value={extensionToken}
                                placeholder={extensionToken ? "" : t("common.loading")}
                                onFocus={(e) => e.target.select()}
                            />
                            <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={copyExtensionToken}
                                disabled={!extensionToken}
                            >
                                {t("common.copy")}
                            </button>
                        </div>
                        <p className="extension-note">
                            <RichText
                                text={t("profile.extensionNote")}
                                values={{
                                    api: <code>{API_URL}</code>,
                                    site: <code>http://localhost:3000</code>,
                                }}
                            />
                        </p>
                    </div>
                </div>
            </section>
        </main>
    );
}
