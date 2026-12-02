'use client';

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { apiFetch, API_URL } from "@/lib/api";

// Хедер с навигацией и выходом из аккаунта
export default function Header() {
    const pathname = usePathname();
    const router = useRouter();
    const onAuthPage = pathname === "/login" || pathname === "/register";

    async function handleLogout() {
        await apiFetch("/api/logout", { method: "POST" });
        router.push("/login");
    }

    if (onAuthPage) return null;

    return (
        <header className={"header"}>
            <div className={"header-div"}>
                <Link href="/" className={"header-div-text"}>Файлообменник</Link>
                <nav className={"header-nav"}>
                    <Link href="/userFiles">Мои файлы</Link>
                    <Link href="/profile">Профиль</Link>
                </nav>
            </div>
            <div className={"header-profile-div"}>
                <button className={"header-profile-div-button"} onClick={handleLogout}>Выход</button>
            </div>
        </header>
    );
}
