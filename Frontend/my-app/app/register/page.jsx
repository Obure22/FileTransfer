import FormRegister from "./FormRegister";

export const metadata = {
    title: 'Регистрация',
    description: 'Это страница регистрации пользователя'
};

export default function RegisterPage() {
    return (
        <main className="auth-main">
            <FormRegister />
            <p style={{ textAlign: "center", marginTop: "16px" }}>
                Уже есть аккаунт? <a href="/login">Войдите</a>
            </p>
        </main>
    );
}
