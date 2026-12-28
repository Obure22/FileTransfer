'use client';

import Link from "next/link";
import { useI18n } from "./LanguageProvider";

// Пока рекламные баннеры не подключены, сетка заполняется пустыми слотами-заглушками.
const AD_SLOTS = 6;

export default function HomeContent() {
    const { t } = useI18n();
    return (
        <main className="home-main">
            <section className="hero">
                <span className="hero-eyebrow">{t("home.eyebrow")}</span>
                <h1 className="hero-title">{t("home.title")}</h1>
                <p className="hero-lede">{t("home.lede")}</p>
                <ul className="hero-features">
                    <li>{t("home.feature1")}</li>
                    <li>{t("home.feature2")}</li>
                    <li>{t("home.feature3")}</li>
                </ul>
                <div className="hero-actions">
                    <Link href="/userFiles" className="btn hero-cta">
                        {t("home.cta")}
                        <span className="hero-cta-arrow" aria-hidden="true">→</span>
                    </Link>
                </div>
            </section>

            <section className="ad-section" aria-label={t("home.adsAria")}>
                <h2 className="ad-section-title">{t("home.adsTitle")}</h2>
                <div className="ad-grid">
                    {Array.from({ length: AD_SLOTS }).map((_, index) => (
                        <div key={index} className="ad-card" aria-hidden="true">
                            <span className="ad-number">{String(index + 1).padStart(2, "0")}</span>
                        </div>
                    ))}
                </div>
            </section>
        </main>
    );
}
