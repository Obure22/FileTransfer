'use client';

import { useState } from "react";
import { useParams } from "next/navigation";
import { API_URL } from "@/lib/api";

export default function SharePage() {
    const { token } = useParams();
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    // Скачивание идёт напрямую по публичной ссылке — авторизация не нужна
    async function handleDownload() {
        setError("");
        setLoading(true);
        try {
            const response = await fetch(`${API_URL}/api/share/${token}`, { credentials: "include" });
            if (!response.ok) {
                setError(await response.text());
                return;
            }
            const disposition = response.headers.get("Content-Disposition") || "";
            const star = disposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
            const plain = disposition.match(/filename\s*=\s*"([^"]+)"/i);
            let filename = "file";
            if (star) {
                try { filename = decodeURIComponent(star[1].trim()); } catch { filename = star[1].trim(); }
            } else if (plain) {
                filename = plain[1].trim();
            }
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = filename;
            a.click();
            URL.revokeObjectURL(url);
        } finally {
            setLoading(false);
        }
    }

    return (
        <main>
            <h1>Файл по ссылке</h1>
            <p>Файл доступен для скачивания без входа в аккаунт, пока действует ссылка.</p>
            <button onClick={handleDownload} disabled={loading}>
                {loading ? "Скачивание…" : "Скачать"}
            </button>
            {error && <p>{error}</p>}
        </main>
    );
}
