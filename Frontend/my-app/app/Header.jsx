'use client';

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch, API_URL } from "@/lib/api";

// Хедер с навигацией и входом/выходом. Состояние авторизации проверяется по /api/users/me.
export default function Header() {
    const pathname = usePathname();
    const router = useRouter();
    const [authenticated, setAuthenticated] = useState(null);
    const onAuthPage = pathname === "/login" || pathname === "/register";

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
    }, [pathname]);

    async function handleLogout() {
        try {
            await apiFetch("/api/logout", { method: "POST" });
        } finally {
            setAuthenticated(false);
            router.push("/login");
        }
    }

    if (onAuthPage) {
        return (
            <header className="header">
                <div className="header-inner">
                    <div className="header-div">
                        <Link href="/" className="header-div-text">Файлообменник</Link>
                    </div>
                </div>
            </header>
        );
    }

    const filesActive = pathname.startsWith("/userFiles") || pathname.startsWith("/userFile/");
    const vaultActive = pathname.startsWith("/vault");

    return (
        <header className="header">
            <div className="header-inner">
                <div className="header-div">
                    <Link href="/" className="header-div-text">Файлообменник</Link>
                    {authenticated && (
                        <nav className="header-nav" aria-label="Основная навигация">
                            <Link href="/userFiles" className={filesActive ? "active" : ""}>Мои файлы</Link>
                            <Link href="/vault" className={vaultActive ? "active" : ""}>Пароли</Link>
                            <Link href="/profile" className={pathname.startsWith("/profile") ? "active" : ""}>Профиль</Link>
                        </nav>
                    )}
                </div>
                <div className="header-profile-div">
                    {authenticated === true && (
                        <button type="button" className="btn-secondary btn-sm" onClick={handleLogout}>Выход</button>
                    )}
                    {authenticated === false && (
                        <Link href="/login" className="btn btn-sm">Войти</Link>
                    )}
                </div>
            </div>
        </header>
    );
}
