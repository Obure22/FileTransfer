import FileManager from './FileManager.jsx';
import { getServerLanguage } from "@/lib/i18n/server";
import { translate } from "@/lib/i18n/core";

export async function generateMetadata() {
    const language = await getServerLanguage();
    return {
        title: translate(language, "meta.userFilesTitle"),
        description: translate(language, "meta.userFilesDescription"),
    };
}

export default function FilesPage() {
    return (
        <main className="page-wide">
            <FileManager />
        </main>
    );
}
