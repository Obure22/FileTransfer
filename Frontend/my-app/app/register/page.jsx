import Link from "next/link";
import FormRegister from "./FormRegister";

export const metadata = {
    title: 'Регистрация',
    description: 'Это страница регистрации пользователя'
};

export default function RegisterPage() {
    return (
        <main className="auth-main">
            <FormRegister />
            <p className="auth-switch">
                Уже есть аккаунт? <Link href="/login">Войдите</Link>
            </p>
        </main>
    );
}
