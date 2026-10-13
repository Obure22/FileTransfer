import Link from "next/link";

export const metadata = {
    title: 'Главная',
    description: 'Файлообменник с ограниченным временем жизни файлов'
};

export default function MainPage() {
    return (
        <main>
            <h1>Файлообменник</h1>
            <p>
                Загружайте файлы с ограниченным сроком хранения, скачивайте их
                и делитесь публичными ссылками. По истечении срока файлы удаляются автоматически.
            </p>
            <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", marginTop: "20px" }}>
                <Link href="/userFiles"><button>Мои файлы</button></Link>
                <Link href="/login"><button className="btn-secondary">Войти</button></Link>
                <Link href="/register"><button className="btn-secondary">Регистрация</button></Link>
            </div>
        </main>
    );
}
