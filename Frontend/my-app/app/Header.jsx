'use client';

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch, API_URL } from "@/lib/api";
import { formatTraffic } from "@/lib/format";

// Хедер с навигацией, полоской трафика и входом/выходом.
// Авторизация проверяется по /api/users/me, тариф и трафик — по /api/subscription.
export default function Header() {
    const pathname = usePathname();
    const router = useRouter();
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
                </div>
            </header>
        );
    }

    const filesActive = pathname.startsWith("/userFiles") || pathname.startsWith("/userFile/");
    const vaultActive = pathname.startsWith("/vault");
    const profileActive = pathname.startsWith("/profile");

    return (
        <header className="header">
            <div className="header-inner">
                <div className="header-div">
                    <Link href="/" className="header-div-text"><img src="/logo.svg" alt="" className="header-logo" width="28" height="28" aria-hidden="true" />FileTransfer</Link>
                    {authenticated && (
                        <nav className="header-nav" aria-label="Основная навигация">
                            <Link href="/userFiles" className={filesActive ? "active" : ""} aria-current={filesActive ? "page" : undefined}>Мои файлы</Link>
                            <Link href="/vault" className={vaultActive ? "active" : ""} aria-current={vaultActive ? "page" : undefined}>Пароли</Link>
                            <Link href="/profile" className={profileActive ? "active" : ""} aria-current={profileActive ? "page" : undefined}>Профиль</Link>
                        </nav>
                    )}
                </div>
                <div className="header-profile-div">
                    {authenticated === true && subscription && (
                        <TrafficMeter subscription={subscription} />
                    )}
                    {authenticated === true && (
                        <button type="button" className="btn-secondary btn-sm" onClick={handleLogout}>Выход</button>
                    )}
                    {authenticated === false && (
                        <Link href="/login" className="btn btn-sm">Войти</Link>
                    )}
                </div>
            </div>
        </header>
    );
}

// Компактная полоска трафика в шапке: израсходовано из месячной квоты тарифа.
function TrafficMeter({ subscription }) {
    const used = subscription.trafficUsedBytes || 0;
    const quota = subscription.trafficQuotaBytes || 1;
    const percent = Math.min(100, Math.max(0, (used / quota) * 100));
    const title = `Трафик за сутки: ${formatTraffic(used)} из ${formatTraffic(quota)}`
        + (subscription.throttled ? " — лимит исчерпан, скорость ограничена" : "");
    return (
        <Link
            href="/profile"
            className={`traffic-meter${subscription.throttled ? " traffic-meter-low" : ""}`}
            title={title}
            aria-label={`Тариф ${subscription.planName}. ${title}`}
        >
            <span className="traffic-meter-top">
                {subscription.plan !== "FREE" && (
                    <span className="traffic-meter-plan">{subscription.planName}</span>
                )}
                <span className="traffic-meter-value">{formatTraffic(used)} из {formatTraffic(quota)}</span>
            </span>
            <span className="traffic-meter-track" aria-hidden="true">
                <span className="traffic-meter-fill" style={{ width: `${percent}%` }} />
            </span>
        </Link>
    );
}
