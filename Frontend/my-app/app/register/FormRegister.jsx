'use client';

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";

export default function FormRegister() {

    const [username, setUsername] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const router = useRouter();

    async function handleRegister(e) {
        e.preventDefault();
        setError("");
        if (!username.trim()) { setError("Введите логин"); return; }
        if (!email.trim()) { setError("Введите почту"); return; }
        if (password.length < 8) { setError("Пароль должен быть не короче 8 символов"); return; }

        const formData = new FormData();
        formData.append("username", username.trim());
        formData.append("email", email.trim());
        formData.append("password", password);

        setSubmitting(true);
        try {
            const response = await apiFetch("/api/users/register", {
                method: "POST",
                body: formData,
            });

            if (response.ok) {
                router.push("/login");
            } else {
                setError((await response.text()) || "Не удалось зарегистрироваться");
            }
        } catch {
            setError("Сервер недоступен. Попробуйте позже.");
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <form className="auth-form" onSubmit={handleRegister} noValidate>
            <div>
                <h1>Регистрация</h1>
                <p className="form-hint">Создайте аккаунт, чтобы загружать файлы, делиться ссылками и скачивать файлы с сайтов через расширение.</p>
            </div>

            <div className="field">
                <label htmlFor="register-username">Логин</label>
                <input
                    id="register-username"
                    type="text"
                    placeholder="Имя пользователя"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    disabled={submitting}
                />
            </div>

            <div className="field">
                <label htmlFor="register-email">Почта</label>
                <input
                    id="register-email"
                    type="email"
                    placeholder="name@example.com"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={submitting}
                />
            </div>

            <div className="field">
                <label htmlFor="register-password">Пароль</label>
                <input
                    id="register-password"
                    type="password"
                    placeholder="Минимум 8 символов"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                />
            </div>

            {error && <p className="form-error" role="alert">{error}</p>}

            <button type="submit" className="auth-submit" disabled={submitting}>
                {submitting ? "Регистрация…" : "Зарегистрироваться"}
            </button>
        </form>
    );
}
