import Link from "next/link";

export const metadata = {
    title: 'Главная',
    description: 'Файлообменник с ограниченным временем жизни файлов и менеджером паролей'
};

// Пока рекламные баннеры не подключены, сетка заполняется пустыми карточками-заглушками.
const AD_SLOTS = 6;

export default function MainPage() {
    return (
        <main className="home-main">
            <Link href="/userFiles" className="hero-banner" aria-label="Перейти в мои файлы">
                <div className="hero-content">
                    <span className="hero-badge">Файлообменник</span>
                    <h1 className="hero-title">Файлы, ссылки и пароли — в одном месте</h1>
                    <p className="hero-text">
                        Загружайте файлы с ограниченным сроком хранения, скачивайте их по ссылке в фоне,
                        делитесь публичными ссылками и храните пароли под шифрованием.
                    </p>
                    <ul className="hero-features">
                        <li>До 100 МБ за файл</li>
                        <li>Автоудаление по таймеру</li>
                        <li>Менеджер паролей</li>
                    </ul>
                    <span className="hero-cta">
                        Перейти в мои файлы
                        <span className="hero-cta-arrow" aria-hidden="true">→</span>
                    </span>
                </div>
                <div className="hero-art" aria-hidden="true">
                    <div className="hero-art-card hero-art-card-back" />
                    <div className="hero-art-card hero-art-card-mid" />
                    <div className="hero-art-card hero-art-card-front">
                        <span className="hero-art-icon">
                            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="5" y="11" width="14" height="9" rx="2" />
                                <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                                <circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none" />
                            </svg>
                        </span>
                        <span className="hero-art-line" />
                        <span className="hero-art-line hero-art-line-short" />
                        <span className="hero-art-line" />
                    </div>
                </div>
            </Link>

            <section className="ad-section" aria-label="Рекламные баннеры">
                <h2 className="ad-section-title">Реклама</h2>
                <div className="ad-grid">
                    {Array.from({ length: AD_SLOTS }).map((_, index) => (
                        <div key={index} className="ad-card" aria-hidden="true">
                            <span className="ad-tag">Реклама</span>
                            <span className="ad-skeleton ad-skeleton-icon" />
                            <span className="ad-skeleton ad-skeleton-line" />
                            <span className="ad-skeleton ad-skeleton-line ad-skeleton-line-short" />
                        </div>
                    ))}
                </div>
            </section>
        </main>
    );
}
