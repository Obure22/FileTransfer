'use client';

import { createContext, useCallback, useContext, useRef, useState } from "react";

// Глобальные toast-уведомления: showToast("текст") или showToast("текст", "error")
const ToastContext = createContext(() => {});

export function useToast() {
    return useContext(ToastContext);
}

export function ToastProvider({ children }) {
    const [toasts, setToasts] = useState([]);
    const nextId = useRef(0);

    const showToast = useCallback((message, type = "success") => {
        const id = nextId.current++;
        setToasts((prev) => [...prev, { id, message, type }]);
        // Уведомление исчезает само через 4 секунды
        setTimeout(() => {
            setToasts((prev) => prev.filter((t) => t.id !== id));
        }, 4000);
    }, []);

    return (
        <ToastContext.Provider value={showToast}>
            {children}
            <div className="toast-container">
                {toasts.map((t) => (
                    <div key={t.id} className={`toast ${t.type === "error" ? "toast-error" : ""}`}>
                        {t.message}
                    </div>
                ))}
            </div>
        </ToastContext.Provider>
    );
}
