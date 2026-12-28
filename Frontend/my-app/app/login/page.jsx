import LoginContent from "./LoginContent";
import { getServerLanguage } from "@/lib/i18n/server";
import { translate } from "@/lib/i18n/core";

export async function generateMetadata() {
    const language = await getServerLanguage();
    return {
        title: translate(language, "meta.loginTitle"),
        description: translate(language, "meta.loginDescription"),
    };
}

export default function LoginPage() {
    return <LoginContent />;
}
