'use client';

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

export default function ProfilePage() {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        apiFetch("/api/users/me")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (data) {
                    setUser(data);
                } else {
                    setError("Не удалось загрузить профиль");
                }
                setLoading(false);
            })
            .catch(() => {
                setError("Сервер недоступен");
                setLoading(false);
            });
    }, []);

    if (loading) return <main><p className="empty-state">Загрузка…</p></main>;
    if (!user) return <main><p className="form-error" role="alert">{error || "Не удалось загрузить профиль"}</p></main>;

    return (
        <main>
            <div className="page-head">
                <h1>Профиль</h1>
                <p className="page-subtitle">Данные вашего аккаунта.</p>
            </div>
            <dl className="profile-list">
                <div className="profile-row">
                    <dt>Логин</dt>
                    <dd>{user.username}</dd>
                </div>
                <div className="profile-row">
                    <dt>Почта</dt>
                    <dd>{user.email}</dd>
                </div>
            </dl>
        </main>
    );
}
