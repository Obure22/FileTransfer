'use client';

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useToast } from "@/app/Toast";

const EMPTY_FORM = { title: "", login: "", password: "", url: "", notes: "" };
const PAGE_SIZE = 5;
// Показанный пароль автоматически скрывается через 30 секунд
const REVEAL_TIMEOUT_MS = 30000;
const PASSWORD_GROUPS = [
    "ABCDEFGHJKLMNPQRSTUVWXYZ",
    "abcdefghijkmnopqrstuvwxyz",
    "23456789",
    "!@#$%^&*()-_=+[]{}?",
];
const PASSWORD_LENGTH = 20;

// Криптостойкий генератор пароля: в пароле гарантированно есть символы из каждой группы.
function generatePassword(length = PASSWORD_LENGTH) {
    const all = PASSWORD_GROUPS.join("");
    const randomIndex = (max) => {
        const limit = Math.floor(0x100000000 / max) * max;
        const buffer = new Uint32Array(1);
        let value;
        do {
            crypto.getRandomValues(buffer);
            value = buffer[0];
        } while (value >= limit);
        return value % max;
    };
    const chars = PASSWORD_GROUPS.map((group) => group[randomIndex(group.length)]);
    while (chars.length < length) {
        chars.push(all[randomIndex(all.length)]);
    }
    for (let i = chars.length - 1; i > 0; i--) {
        const j = randomIndex(i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join("");
}

// Менеджер паролей: записи хранятся на сервере в зашифрованном виде (AES-256-GCM),
// список приходит без паролей, а сам пароль запрашивается отдельно кнопкой «Показать».
export default function VaultManager() {
    const showToast = useToast();
    const [entries, setEntries] = useState([]);
    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState("");
    const [page, setPage] = useState(1);
    const [form, setForm] = useState(EMPTY_FORM);
    const [showFormPassword, setShowFormPassword] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState("");
    const [revealed, setRevealed] = useState({});
    const [busyId, setBusyId] = useState(null);
    const [pendingDelete, setPendingDelete] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const formRef = useRef(null);
    const timersRef = useRef(new Map());

    const load = useCallback(async () => {
        try {
            const response = await apiFetch("/api/vault");
            if (response.ok) {
                setEntries(await response.json());
            }
        } catch {
            // сеть недоступна — оставляем текущий список
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        load();
        const timers = timersRef.current;
        return () => {
            timers.forEach((timer) => clearTimeout(timer));
            timers.clear();
        };
    }, [load]);

    const hidePassword = useCallback((entryId) => {
        const timer = timersRef.current.get(entryId);
        if (timer) {
            clearTimeout(timer);
            timersRef.current.delete(entryId);
        }
        setRevealed((prev) => {
            if (!(entryId in prev)) return prev;
            const next = { ...prev };
            delete next[entryId];
            return next;
        });
    }, []);

    function setField(name, value) {
        setForm((prev) => ({ ...prev, [name]: value }));
    }

    function resetForm() {
        setForm(EMPTY_FORM);
        setEditingId(null);
        setShowFormPassword(false);
        setFormError("");
    }

    function handleGenerate() {
        const password = generatePassword();
        setField("password", password);
        setShowFormPassword(true);
        showToast("Пароль сгенерирован");
    }

    async function handleSubmit(e) {
        e.preventDefault();
        const title = form.title.trim();
        if (!title) {
            setFormError("Укажите название (например, название сервиса)");
            return;
        }
        if (!editingId && !form.password) {
            setFormError("Укажите пароль");
            return;
        }
        if (form.password && !form.password.trim()) {
            setFormError("Пароль не может состоять только из пробелов");
            return;
        }

        setSubmitting(true);
        setFormError("");
        try {
            const response = await apiFetch(
                editingId ? `/api/vault/${editingId}` : "/api/vault",
                {
                    method: editingId ? "PUT" : "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        title,
                        login: form.login,
                        password: form.password,
                        url: form.url,
                        notes: form.notes,
                    }),
                }
            );
            if (!response.ok) {
                setFormError((await response.text()) || "Не удалось сохранить запись");
                return;
            }
            showToast(editingId ? "Запись обновлена" : "Пароль сохранён");
            if (editingId) {
                hidePassword(editingId);
            } else {
                // Новая запись появляется в начале списка — показываем первую страницу
                setQuery("");
                setPage(1);
            }
            resetForm();
            await load();
        } catch {
            setFormError("Сервер недоступен");
        } finally {
            setSubmitting(false);
        }
    }

    function startEdit(entry) {
        hidePassword(entry.id);
        setEditingId(entry.id);
        setForm({
            title: entry.title || "",
            login: entry.login || "",
            password: "",
            url: entry.url || "",
            notes: entry.notes || "",
        });
        setShowFormPassword(false);
        setFormError("");
        formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    async function fetchPassword(entry) {
        const response = await apiFetch(`/api/vault/${entry.id}/password`);
        if (!response.ok) {
            showToast((await response.text()) || "Не удалось получить пароль", "error");
            return null;
        }
        const data = await response.json();
        return data.password;
    }

    async function handleReveal(entry) {
        if (entry.id in revealed) {
            hidePassword(entry.id);
            return;
        }
        setBusyId(entry.id);
        try {
            const password = await fetchPassword(entry);
            if (password == null) return;
            setRevealed((prev) => ({ ...prev, [entry.id]: password }));
            const timer = setTimeout(() => hidePassword(entry.id), REVEAL_TIMEOUT_MS);
            timersRef.current.set(entry.id, timer);
        } catch {
            showToast("Сервер недоступен", "error");
        } finally {
            setBusyId(null);
        }
    }

    async function copyPassword(entry) {
        setBusyId(entry.id);
        try {
            const password = entry.id in revealed ? revealed[entry.id] : await fetchPassword(entry);
            if (password == null) return;
            await navigator.clipboard.writeText(password);
            showToast("Пароль скопирован в буфер обмена");
        } catch {
            showToast("Не удалось скопировать пароль", "error");
        } finally {
            setBusyId(null);
        }
    }

    async function copyText(value, successMessage) {
        try {
            await navigator.clipboard.writeText(value);
            showToast(successMessage);
        } catch {
            showToast("Не удалось скопировать", "error");
        }
    }

    async function confirmDelete() {
        if (!pendingDelete) return;
        const entry = pendingDelete;
        setDeleting(true);
        try {
            const response = await apiFetch(`/api/vault/${entry.id}`, { method: "DELETE" });
            if (!response.ok && response.status !== 204 && response.status !== 404) {
                showToast((await response.text()) || "Не удалось удалить запись", "error");
                return;
            }
            hidePassword(entry.id);
            if (editingId === entry.id) {
                resetForm();
            }
            setPendingDelete(null);
            showToast("Запись удалена");
            await load();
        } catch {
            showToast("Сервер недоступен", "error");
        } finally {
            setDeleting(false);
        }
    }

    const normalizedQuery = query.trim().toLowerCase();
    const filteredEntries = normalizedQuery
        ? entries.filter((entry) => (entry.title || "").toLowerCase().includes(normalizedQuery))
        : entries;
    const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const pageEntries = filteredEntries.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
    const rangeFrom = filteredEntries.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
    const rangeTo = Math.min(filteredEntries.length, currentPage * PAGE_SIZE);

    function handleQueryChange(e) {
        setQuery(e.target.value);
        setPage(1);
    }

    return (
        <div className="vault-manager">
            <div className="page-head">
                <h1>Менеджер паролей</h1>
                <p className="page-subtitle">
                    Храните логины и пароли от сайтов и сервисов в одном месте. Пароли шифруются
                    на сервере (AES-256-GCM) и доступны только вам.
                </p>
            </div>

            <section className="panel vault-form-panel" ref={formRef}>
                <div className="panel-head">
                    <h2>{editingId ? "Редактировать запись" : "Добавить пароль"}</h2>
                    <p className="panel-hint">
                        {editingId
                            ? "Измените нужные поля. Оставьте пароль пустым, чтобы сохранить прежний."
                            : "Заполните название и пароль — остальное по желанию."}
                    </p>
                </div>

                <form className="vault-form" onSubmit={handleSubmit} noValidate>
                    {formError && <p className="form-error" role="alert">{formError}</p>}

                    <div className="vault-form-grid">
                        <div className="field">
                            <label htmlFor="vault-title">Название *</label>
                            <input
                                id="vault-title"
                                type="text"
                                placeholder="Например, Госуслуги"
                                maxLength={200}
                                value={form.title}
                                onChange={(e) => setField("title", e.target.value)}
                                disabled={submitting}
                            />
                        </div>

                        <div className="field">
                            <label htmlFor="vault-login">Логин или e-mail</label>
                            <input
                                id="vault-login"
                                type="text"
                                autoComplete="off"
                                placeholder="user@example.com"
                                maxLength={500}
                                value={form.login}
                                onChange={(e) => setField("login", e.target.value)}
                                disabled={submitting}
                            />
                        </div>

                        <div className="field vault-field-wide">
                            <label htmlFor="vault-password">Пароль {editingId ? "" : "*"}</label>
                            <div className="vault-password-row">
                                <input
                                    id="vault-password"
                                    type={showFormPassword ? "text" : "password"}
                                    autoComplete="new-password"
                                    placeholder={editingId ? "Оставьте пустым, чтобы не менять" : "Введите или сгенерируйте пароль"}
                                    maxLength={1024}
                                    value={form.password}
                                    onChange={(e) => setField("password", e.target.value)}
                                    disabled={submitting}
                                />
                                <button
                                    type="button"
                                    className="btn-secondary btn-sm"
                                    onClick={() => setShowFormPassword((value) => !value)}
                                    disabled={submitting}
                                >
                                    {showFormPassword ? "Скрыть" : "Показать"}
                                </button>
                                <button
                                    type="button"
                                    className="btn-secondary btn-sm"
                                    onClick={handleGenerate}
                                    disabled={submitting}
                                >
                                    Сгенерировать
                                </button>
                            </div>
                        </div>

                        <div className="field vault-field-wide">
                            <label htmlFor="vault-url">Адрес сайта</label>
                            <input
                                id="vault-url"
                                type="url"
                                inputMode="url"
                                placeholder="https://example.com"
                                maxLength={2048}
                                value={form.url}
                                onChange={(e) => setField("url", e.target.value)}
                                disabled={submitting}
                            />
                        </div>

                        <div className="field vault-field-wide">
                            <label htmlFor="vault-notes">Заметка</label>
                            <textarea
                                id="vault-notes"
                                rows={2}
                                placeholder="Дополнительная информация: ответ на секретный вопрос, код восстановления и т. п."
                                maxLength={4000}
                                value={form.notes}
                                onChange={(e) => setField("notes", e.target.value)}
                                disabled={submitting}
                            />
                        </div>
                    </div>

                    <div className="vault-form-actions">
                        <button type="submit" disabled={submitting}>
                            {submitting ? "Сохранение…" : editingId ? "Сохранить изменения" : "Сохранить пароль"}
                        </button>
                        {editingId && (
                            <button type="button" className="btn-secondary" onClick={resetForm} disabled={submitting}>
                                Отмена
                            </button>
                        )}
                    </div>
                </form>
            </section>

            <section className="vault-section">
                <div className="section-head">
                    <h2>Сохранённые пароли</h2>
                    {!loading && <span className="count-badge">{entries.length}</span>}
                </div>

                {!loading && entries.length > 0 && (
                    <div className="list-toolbar">
                        <input
                            type="search"
                            className="list-search"
                            placeholder="Поиск по названию"
                            aria-label="Поиск по названию записи"
                            value={query}
                            onChange={handleQueryChange}
                        />
                        {normalizedQuery && (
                            <span className="list-toolbar-count">Найдено: {filteredEntries.length}</span>
                        )}
                    </div>
                )}

                {loading ? (
                    <p className="empty-state">Загрузка…</p>
                ) : entries.length === 0 ? (
                    <p className="empty-state">Записей пока нет — добавьте первый пароль в форме выше.</p>
                ) : filteredEntries.length === 0 ? (
                    <p className="empty-state">Ничего не найдено по запросу «{query.trim()}».</p>
                ) : (
                    <>
                    <ul className="vault-list">
                        {pageEntries.map((entry) => {
                            const isRevealed = entry.id in revealed;
                            const isBusy = busyId === entry.id;
                            const safeUrl = entry.url && /^https?:\/\//i.test(entry.url) ? entry.url : null;
                            return (
                                <li key={entry.id} className="vault-item">
                                    <div className="vault-item-main">
                                        <div className="vault-item-head">
                                            <h3 className="vault-title">{entry.title}</h3>
                                            {entry.url && (
                                                safeUrl ? (
                                                    <a
                                                        className="vault-url"
                                                        href={safeUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                    >
                                                        {entry.url}
                                                    </a>
                                                ) : (
                                                    <span className="vault-url">{entry.url}</span>
                                                )
                                            )}
                                        </div>

                                        <dl className="vault-meta">
                                            <div className="vault-meta-row">
                                                <dt>Логин</dt>
                                                <dd>{entry.login || "—"}</dd>
                                            </div>
                                            <div className="vault-meta-row">
                                                <dt>Пароль</dt>
                                                <dd className="vault-password-value">
                                                    {isRevealed ? <code>{revealed[entry.id]}</code> : "••••••••••••"}
                                                </dd>
                                            </div>
                                            {entry.notes && (
                                                <div className="vault-meta-row">
                                                    <dt>Заметка</dt>
                                                    <dd className="vault-notes">{entry.notes}</dd>
                                                </div>
                                            )}
                                        </dl>

                                        <p className="file-meta">Изменено {formatDate(entry.updatedAt)}</p>
                                    </div>

                                    <div className="file-actions vault-actions">
                                        <button
                                            type="button"
                                            className="btn-secondary"
                                            onClick={() => handleReveal(entry)}
                                            disabled={isBusy}
                                        >
                                            {isRevealed ? "Скрыть" : "Показать"}
                                        </button>
                                        <button
                                            type="button"
                                            className="btn-secondary"
                                            onClick={() => copyPassword(entry)}
                                            disabled={isBusy}
                                        >
                                            Копировать пароль
                                        </button>
                                        {entry.login && (
                                            <button
                                                type="button"
                                                className="btn-secondary"
                                                onClick={() => copyText(entry.login, "Логин скопирован в буфер обмена")}
                                            >
                                                Копировать логин
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            className="btn-secondary"
                                            onClick={() => startEdit(entry)}
                                        >
                                            Изменить
                                        </button>
                                        <button
                                            type="button"
                                            className="btn-danger"
                                            onClick={() => setPendingDelete(entry)}
                                        >
                                            Удалить
                                        </button>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                    {filteredEntries.length > PAGE_SIZE && (
                        <nav className="pagination" aria-label="Постраничная навигация">
                            <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => setPage(currentPage - 1)}
                                disabled={currentPage <= 1}
                            >
                                ← Назад
                            </button>
                            <span className="pagination-info">
                                Страница {currentPage} из {totalPages} · показано {rangeFrom}–{rangeTo} из {filteredEntries.length}
                            </span>
                            <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => setPage(currentPage + 1)}
                                disabled={currentPage >= totalPages}
                            >
                                Вперёд →
                            </button>
                        </nav>
                    )}
                    </>
                )}
            </section>

            {pendingDelete && (
                <div className="modal-overlay" onClick={() => !deleting && setPendingDelete(null)}>
                    <div
                        className="modal"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="vault-delete-title"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <form onSubmit={(e) => { e.preventDefault(); confirmDelete(); }}>
                            <h2 id="vault-delete-title">Удалить запись «{pendingDelete.title}»?</h2>
                            <p className="panel-hint">Пароль будет удалён безвозвратно.</p>
                            <div className="modal-buttons">
                                <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => setPendingDelete(null)}
                                    disabled={deleting}
                                >
                                    Отмена
                                </button>
                                <button type="submit" className="btn-danger" disabled={deleting}>
                                    {deleting ? "Удаление…" : "Удалить"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
