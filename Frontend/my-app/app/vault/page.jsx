import VaultManager from "./VaultManager.jsx";

export const metadata = {
    title: 'Пароли',
    description: 'Менеджер паролей: безопасное хранение логинов и паролей'
};

export default function VaultPage() {
    return (
        <main className="page-wide">
            <VaultManager />
        </main>
    );
}
