'use client';

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";

export default function FormRegister() {

    const [username, setUsername] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const router = useRouter();

    async function handleRegister(e) {
        e.preventDefault();
        setError("");
        if (!username) { setError("Введите логин"); return; }
        if (!email) { setError("Введите почту"); return; }
        if (password.length < 8) { setError("Пароль должен быть не короче 8 символов"); return; }

        const formData = new FormData();
        formData.append("username", username);
        formData.append("email", email);
        formData.append("password", password);

        const response = await apiFetch("/api/users/register", {
            method: "POST",
            body: formData,
        });

        if (response.ok) {
            router.push("/login");
        } else {
            setError(await response.text());
        }
    }

    return (
        <form onSubmit={handleRegister}>
            <input
                type="text"
                placeholder="Имя пользователя"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
            />
            <input
                type="email"
                placeholder="Почта"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
            />
            <input
                type="password"
                placeholder="Пароль (минимум 8 символов)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
            />

            <button type="submit">Зарегистрироваться</button>
            {error && <p>{error}</p>}
        </form>
    );
}
