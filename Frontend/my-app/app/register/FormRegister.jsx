'use client';

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { useI18n } from "@/app/LanguageProvider";

export default function FormRegister() {
    const { t, localizeError } = useI18n();
    const [username, setUsername] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const router = useRouter();

    async function handleRegister(e) {
        e.preventDefault();
        setError("");
        if (!username.trim()) { setError(t("register.errorUsernameRequired")); return; }
        if (!email.trim()) { setError(t("register.errorEmailRequired")); return; }
        if (password.length < 8) { setError(t("register.errorPasswordShort")); return; }

        const formData = new FormData();
        formData.append("username", username.trim());
        formData.append("email", email.trim());
        formData.append("password", password);

        setSubmitting(true);
        try {
            const response = await apiFetch("/api/users/register", {
                method: "POST",
                body: formData,
            });

            if (response.ok) {
                router.push("/login");
            } else {
                setError(localizeError(await response.text()) || t("register.errorFailed"));
            }
        } catch {
            setError(t("common.serverUnavailableRetry"));
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <form className="auth-form" onSubmit={handleRegister} noValidate>
            <div>
                <h1>{t("register.heading")}</h1>
                <p className="form-hint">{t("register.hint")}</p>
            </div>

            <div className="field">
                <label htmlFor="register-username">{t("register.usernameLabel")}</label>
                <input
                    id="register-username"
                    type="text"
                    placeholder={t("register.usernamePlaceholder")}
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    disabled={submitting}
                />
            </div>

            <div className="field">
                <label htmlFor="register-email">{t("register.emailLabel")}</label>
                <input
                    id="register-email"
                    type="email"
                    placeholder="name@example.com"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={submitting}
                />
            </div>

            <div className="field">
                <label htmlFor="register-password">{t("register.passwordLabel")}</label>
                <input
                    id="register-password"
                    type="password"
                    placeholder={t("register.passwordPlaceholder")}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                />
            </div>

            {error && <p className="form-error" role="alert">{error}</p>}

            <button type="submit" className="auth-submit" disabled={submitting}>
                {submitting ? t("register.submitting") : t("register.submit")}
            </button>
        </form>
    );
}
