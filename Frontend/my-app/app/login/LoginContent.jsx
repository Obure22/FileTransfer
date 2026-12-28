'use client';

import Link from "next/link";
import FormLogin from "./FormLogin";
import { useI18n } from "@/app/LanguageProvider";

export default function LoginContent() {
    const { t } = useI18n();
    return (
        <main className="auth-main">
            <FormLogin />
            <p className="auth-switch">
                {t("login.switchText")} <Link href="/register">{t("login.switchLink")}</Link>
            </p>
        </main>
    );
}
