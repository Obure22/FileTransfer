'use client';

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";

export default function FormLogin() {

    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const router = useRouter();

    async function handleLogin(e) {
        e.preventDefault();
        setError("");
        if (!username.trim()) { setError("Введите логин"); return; }
        if (!password) { setError("Введите пароль"); return; }

        const formData = new FormData();
        formData.append("username", username.trim());
        formData.append("password", password);

        setSubmitting(true);
        try {
            const response = await apiFetch("/api/login", {
                method: "POST",
                body: formData,
            });

            if (response.ok) {
                router.push("/userFiles");
            } else {
                setError((await response.text()) || "Не удалось войти");
            }
        } catch {
            setError("Сервер недоступен. Попробуйте позже.");
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <form className="auth-form" onSubmit={handleLogin} noValidate>
            <div>
                <h1>Вход в аккаунт</h1>
                <p className="form-hint">Введите логин и пароль, чтобы перейти к своим файлам.</p>
            </div>

            <div className="field">
                <label htmlFor="login-username">Логин</label>
                <input
                    id="login-username"
                    type="text"
                    placeholder="Имя пользователя"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    disabled={submitting}
                />
            </div>

            <div className="field">
                <label htmlFor="login-password">Пароль</label>
                <input
                    id="login-password"
                    type="password"
                    placeholder="Пароль"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                />
            </div>

            {error && <p className="form-error" role="alert">{error}</p>}

            <button type="submit" className="auth-submit" disabled={submitting}>
                {submitting ? "Вход…" : "Войти"}
            </button>
        </form>
    );
}
