import Link from "next/link";

export const metadata = {
    title: 'Главная',
    description: 'FileTransfer — файлообменник с ограниченным временем жизни файлов, подписками и менеджером паролей'
};

// Пока рекламные баннеры не подключены, сетка заполняется пустыми слотами-заглушками.
const AD_SLOTS = 6;

export default function MainPage() {
    return (
        <main className="home-main">
            <section className="hero">
                <span className="hero-eyebrow">Личное хранилище</span>
                <h1 className="hero-title">Файлы, ссылки и пароли — в одном месте</h1>
                <p className="hero-lede">
                    Загружайте файлы с ограниченным сроком хранения, скачивайте их с сайтов через расширение для браузера,
                    делитесь публичными ссылками и храните пароли под шифрованием.
                </p>
                <ul className="hero-features">
                    <li>До 100 МБ бесплатно, до 2 ГБ по подписке</li>
                    <li>6 ГБ трафика в сутки на обычной скорости</li>
                    <li>Автоудаление по таймеру и менеджер паролей</li>
                </ul>
                <div className="hero-actions">
                    <Link href="/userFiles" className="btn hero-cta">
                        Перейти в мои файлы
                        <span className="hero-cta-arrow" aria-hidden="true">→</span>
                    </Link>
                </div>
            </section>

            <section className="ad-section" aria-label="Рекламные баннеры">
                <h2 className="ad-section-title">Реклама</h2>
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
