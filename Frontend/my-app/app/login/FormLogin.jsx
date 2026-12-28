'use client';

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { useI18n } from "@/app/LanguageProvider";

export default function FormLogin() {
    const { t, localizeError } = useI18n();
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const router = useRouter();

    async function handleLogin(e) {
        e.preventDefault();
        setError("");
        if (!username.trim()) { setError(t("login.errorUsernameRequired")); return; }
        if (!password) { setError(t("login.errorPasswordRequired")); return; }

        const formData = new FormData();
        formData.append("username", username.trim());
        formData.append("password", password);

        setSubmitting(true);
        try {
            const response = await apiFetch("/api/login", {
                method: "POST",
                body: formData,
            });

            if (response.ok) {
                router.push("/userFiles");
            } else {
                setError(localizeError(await response.text()) || t("login.errorFailed"));
            }
        } catch {
            setError(t("common.serverUnavailableRetry"));
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <form className="auth-form" onSubmit={handleLogin} noValidate>
            <div>
                <h1>{t("login.heading")}</h1>
                <p className="form-hint">{t("login.hint")}</p>
            </div>

            <div className="field">
                <label htmlFor="login-username">{t("login.usernameLabel")}</label>
                <input
                    id="login-username"
                    type="text"
                    placeholder={t("login.usernamePlaceholder")}
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    disabled={submitting}
                />
            </div>

            <div className="field">
                <label htmlFor="login-password">{t("login.passwordLabel")}</label>
                <input
                    id="login-password"
                    type="password"
                    placeholder={t("login.passwordLabel")}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                />
            </div>

            {error && <p className="form-error" role="alert">{error}</p>}

            <button type="submit" className="auth-submit" disabled={submitting}>
                {submitting ? t("login.submitting") : t("login.submit")}
            </button>
        </form>
    );
}
