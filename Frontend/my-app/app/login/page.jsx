import Link from "next/link";
import FormLogin from "./FormLogin";

export const metadata = {
    title: 'Вход',
    description: 'Это страница авторизации пользователя'
};

export default function LoginPage() {
    return (
        <main className="auth-main">
            <FormLogin />
            <p className="auth-switch">
                Нет аккаунта? <Link href="/register">Зарегистрируйтесь</Link>
            </p>
        </main>
    );
}
