'use client';

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

export default function ProfilePage() {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        apiFetch("/api/users/me")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                setUser(data);
                setLoading(false);
            })
            .catch(() => setLoading(false));
    }, []);

    if (loading) return <main><p>Загрузка…</p></main>;
    if (!user) return <main><p>Не удалось загрузить профиль</p></main>;

    return (
        <main>
            <h1>Профиль</h1>
            <p>Логин: {user.username}</p>
            <p>Почта: {user.email}</p>
        </main>
    );
}
