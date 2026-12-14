import HomeActions from "./HomeActions";

export const metadata = {
    title: 'Главная',
    description: 'Файлообменник с ограниченным временем жизни файлов'
};

export default function MainPage() {
    return (
        <main>
            <h1>Файлообменник</h1>
            <p className="page-subtitle">
                Загружайте файлы с ограниченным сроком хранения, скачивайте их по ссылке
                и делитесь публичными ссылками. По истечении срока файлы удаляются автоматически.
            </p>
            <HomeActions />
        </main>
    );
}
