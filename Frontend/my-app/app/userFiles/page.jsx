import FileManager from './FileManager.jsx';

export const metadata = {
    title: 'Мои файлы',
    description: 'Список файлов пользователя'
};

export default function FilesPage() {
    return (
        <main>
            <FileManager />
        </main>
    );
}
