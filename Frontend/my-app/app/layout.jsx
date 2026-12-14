import "./globals.css";
import "@/app/ui/main.css";
import Header from "./Header";
import { ToastProvider } from "./Toast";

export const metadata = {
    title: {
        default: "Файлообменник",
        template: "%s — Файлообменник",
    },
    description: "Файлообменник с ограниченным временем жизни файлов и менеджером паролей",
};

export const viewport = {
    width: "device-width",
    initialScale: 1,
    themeColor: "#2563eb",
};

export default function RootLayout({ children }) {
    return (
        <html lang="ru">
            <body>
                <ToastProvider>
                    <Header />
                    {children}
                    <footer className="footer">
                        <p className="footer-text">© 2025 свэн-тим</p>
                    </footer>
                </ToastProvider>
            </body>
        </html>
    );
}
