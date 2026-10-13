'use client';

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";

export default function FormLogin() {

    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const router = useRouter();

    async function handleLogin(e) {
        e.preventDefault();
        setError("");
        if (!username) { setError("Введите логин"); return; }
        if (!password) { setError("Введите пароль"); return; }

        const formData = new FormData();
        formData.append("username", username);
        formData.append("password", password);

        const response = await apiFetch("/api/login", {
            method: "POST",
            body: formData,
        });

        if (response.ok) {
            router.push("/userFiles");
        } else {
            setError(await response.text());
        }
    }

    return (
        <form onSubmit={handleLogin}>
            <input
                type="text"
                placeholder="Имя пользователя"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
            />

            <input
                type="password"
                placeholder="Пароль"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
            />

            <button type="submit">Войти</button>
            {error && <p>{error}</p>}
        </form>
    );
}
