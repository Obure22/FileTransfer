import HomeActions from "./HomeActions";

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
            <HomeActions />
        </main>
    );
}
