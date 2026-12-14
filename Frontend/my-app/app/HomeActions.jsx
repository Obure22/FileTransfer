'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { API_URL } from "@/lib/api";

export default function HomeActions() {
    const [authenticated, setAuthenticated] = useState(null);

    useEffect(() => {
        let cancelled = false;

        fetch(`${API_URL}/api/users/me`, { credentials: "include" })
            .then((res) => {
                if (!cancelled) setAuthenticated(res.ok);
            })
            .catch(() => {
                if (!cancelled) setAuthenticated(false);
            });

        return () => { cancelled = true; };
    }, []);

    return (
        <div className="home-actions">
            <Link href="/userFiles" className="btn">Мои файлы</Link>
            {authenticated === false && (
                <>
                    <Link href="/login" className="btn btn-secondary">Войти</Link>
                    <Link href="/register" className="btn btn-secondary">Регистрация</Link>
                </>
            )}
        </div>
    );
}
