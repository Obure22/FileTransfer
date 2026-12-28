'use client';

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch, API_URL } from "@/lib/api";
import { useI18n } from "./LanguageProvider";
import LanguageSwitcher from "./LanguageSwitcher";

// Хедер с навигацией, полоской трафика и входом/выходом.
// Авторизация проверяется по /api/users/me, тариф и трафик — по /api/subscription.
export default function Header() {
    const pathname = usePathname();
    const router = useRouter();
    const { t } = useI18n();
    const [authenticated, setAuthenticated] = useState(null);
    const [subscription, setSubscription] = useState(null);
    const onAuthPage = pathname === "/login" || pathname === "/register";

    useEffect(() => {
        let cancelled = false;

        async function loadSubscription() {
            try {
                const res = await fetch(`${API_URL}/api/subscription`, { credentials: "include" });
                if (!cancelled) {
                    setSubscription(res.ok ? await res.json() : null);
                }
            } catch {
                if (!cancelled) setSubscription(null);
            }
        }

        fetch(`${API_URL}/api/users/me`, { credentials: "include" })
            .then((res) => {
                if (cancelled) return;
                setAuthenticated(res.ok);
                if (res.ok) {
                    loadSubscription();
                } else {
                    setSubscription(null);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setAuthenticated(false);
                    setSubscription(null);
                }
            });

        // Профиль и список файлов шлют событие после покупки подписки или скачивания
        const onSubscriptionChanged = () => { loadSubscription(); };
        window.addEventListener("subscription:changed", onSubscriptionChanged);
        return () => {
            cancelled = true;
            window.removeEventListener("subscription:changed", onSubscriptionChanged);
        };
    }, [pathname]);

    async function handleLogout() {
        try {
            await apiFetch("/api/logout", { method: "POST" });
        } finally {
            setAuthenticated(false);
            setSubscription(null);
            router.push("/login");
        }
    }

    if (onAuthPage) {
        return (
            <header className="header">
                <div className="header-inner">
                    <div className="header-div">
                        <Link href="/" className="header-div-text"><img src="/logo.svg" alt="" className="header-logo" width="28" height="28" aria-hidden="true" />FileTransfer</Link>
                    </div>
                    <div className="header-profile-div">
                        <LanguageSwitcher />
                    </div>
                </div>
            </header>
        );
    }

    const filesActive = pathname.startsWith("/userFiles") || pathname.startsWith("/userFile/");
    const profileActive = pathname.startsWith("/profile");

    return (
        <header className="header">
            <div className="header-inner">
                <div className="header-div">
                    <Link href="/" className="header-div-text"><img src="/logo.svg" alt="" className="header-logo" width="28" height="28" aria-hidden="true" />FileTransfer</Link>
                    {authenticated && (
                        <nav className="header-nav" aria-label={t("nav.aria")}>
                            <Link href="/userFiles" className={filesActive ? "active" : ""} aria-current={filesActive ? "page" : undefined}>{t("nav.files")}</Link>
                            <Link href="/profile" className={profileActive ? "active" : ""} aria-current={profileActive ? "page" : undefined}>{t("nav.profile")}</Link>
                        </nav>
                    )}
                </div>
                <div className="header-profile-div">
                    <LanguageSwitcher />
                    {authenticated === true && subscription && (
                        <TrafficMeter subscription={subscription} />
                    )}
                    {authenticated === true && (
                        <button type="button" className="btn-secondary btn-sm" onClick={handleLogout}>{t("nav.logout")}</button>
                    )}
                    {authenticated === false && (
                        <Link href="/login" className="btn btn-sm">{t("nav.login")}</Link>
                    )}
                </div>
            </div>
        </header>
    );
}

// Компактная полоска трафика в шапке: израсходовано из месячной квоты тарифа.
function TrafficMeter({ subscription }) {
    const { t, formatTraffic } = useI18n();
    const used = subscription.trafficUsedBytes || 0;
    const quota = subscription.trafficQuotaBytes || 1;
    const percent = Math.min(100, Math.max(0, (used / quota) * 100));
    const title = t(subscription.throttled ? "traffic.titleThrottled" : "traffic.title", {
        used: formatTraffic(used),
        quota: formatTraffic(quota),
    });
    return (
        <Link
            href="/profile"
            className={`traffic-meter${subscription.throttled ? " traffic-meter-low" : ""}`}
            title={title}
            aria-label={t("traffic.planAria", { plan: subscription.planName, title })}
        >
            <span className="traffic-meter-top">
                {subscription.plan !== "FREE" && (
                    <span className="traffic-meter-plan">{subscription.planName}</span>
                )}
                <span className="traffic-meter-value">
                    {t("traffic.usedOf", { used: formatTraffic(used), quota: formatTraffic(quota) })}
                </span>
            </span>
            <span className="traffic-meter-track" aria-hidden="true">
                <span className="traffic-meter-fill" style={{ width: `${percent}%` }} />
            </span>
        </Link>
    );
}
