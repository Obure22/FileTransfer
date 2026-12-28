import HomeContent from "./HomeContent";
import { getServerLanguage } from "@/lib/i18n/server";
import { translate } from "@/lib/i18n/core";

export async function generateMetadata() {
    const language = await getServerLanguage();
    return {
        title: translate(language, "meta.homeTitle"),
        description: translate(language, "meta.description"),
    };
}

export default function MainPage() {
    return <HomeContent />;
}
