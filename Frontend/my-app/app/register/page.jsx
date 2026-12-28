import RegisterContent from "./RegisterContent";
import { getServerLanguage } from "@/lib/i18n/server";
import { translate } from "@/lib/i18n/core";

export async function generateMetadata() {
    const language = await getServerLanguage();
    return {
        title: translate(language, "meta.registerTitle"),
        description: translate(language, "meta.registerDescription"),
    };
}

export default function RegisterPage() {
    return <RegisterContent />;
}
