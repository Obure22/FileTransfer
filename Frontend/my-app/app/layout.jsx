import "./globals.css";
import "@/app/ui/main.css";
import Header from "./Header";
import { ToastProvider } from "./Toast";
import { LanguageProvider } from "./LanguageProvider";
import { getServerLanguage } from "@/lib/i18n/server";
import { translate } from "@/lib/i18n/core";

export async function generateMetadata() {
    const language = await getServerLanguage();
    return {
        title: {
            default: "FileTransfer",
            template: "%s — FileTransfer",
        },
        description: translate(language, "meta.description"),
    };
}

export const viewport = {
    width: "device-width",
    initialScale: 1,
    themeColor: "#f4f2ec",
};

export default async function RootLayout({ children }) {
    const language = await getServerLanguage();
    return (
        <html lang={language}>
            <body>
                <LanguageProvider initialLanguage={language}>
                    <ToastProvider>
                        <Header />
                        {children}
                        <footer className="footer">
                            <p className="footer-text">© 2025 свэн-тим</p>
                        </footer>
                    </ToastProvider>
                </LanguageProvider>
            </body>
        </html>
    );
}
