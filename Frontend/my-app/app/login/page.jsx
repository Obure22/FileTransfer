import FormLogin from "./FormLogin";

export const metadata = {
    title: 'Вход',
    description: 'Это страница авторизации пользователя'
};

export default function LoginPage() {
    return (
        <main className="auth-main">
            <FormLogin />
            <p style={{ textAlign: "center", marginTop: "16px" }}>
                Нет аккаунта? <a href="/register">Зарегистрируйтесь</a>
            </p>
        </main>
    );
}
