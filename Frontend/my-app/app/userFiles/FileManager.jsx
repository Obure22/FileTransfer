'use client';

import { useEffect, useState } from "react";
import FilesList from "./FilesList.jsx";
import FormUpload from "./FormUpload.jsx";
import { apiFetch } from "@/lib/api";

export default function FileManager() {
    const [files, setFiles] = useState([]);
    const [loading, setLoading] = useState(true);

    async function fetchFiles(){
        try {
            const response = await apiFetch(`/api/files/user`);
            if (response.ok) {
                setFiles(await response.json());
            }
        } finally {
            setLoading(false);
        }
    }

    useEffect(
        ()=>{
            fetchFiles();
        },
        []
    )

    return(
        <div>
            <FormUpload fetchWhenUploaded={fetchFiles}/>
            {loading ? <p>Загрузка…</p> : <FilesList files={files} onRefresh={fetchFiles}/>}
        </div>
    );
}
