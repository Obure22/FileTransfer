'use client';

import Link from "next/link";
import FormRegister from "./FormRegister";
import { useI18n } from "@/app/LanguageProvider";

export default function RegisterContent() {
    const { t } = useI18n();
    return (
        <main className="auth-main">
            <FormRegister />
            <p className="auth-switch">
                {t("register.switchText")} <Link href="/login">{t("register.switchLink")}</Link>
            </p>
        </main>
    );
}
