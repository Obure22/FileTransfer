import { Fragment } from "react";

// Подставляет React-элементы в текст по меткам [[name]].
// Нужен, чтобы в переведённой строке сохранить <code>, <a> и т.п. на любом порядке слов.
export default function RichText({ text, values }) {
    const source = String(text ?? "");
    const names = Object.keys(values || {});
    if (names.length === 0) return source;

    const pattern = new RegExp(`(\\[\\[(?:${names.join("|")})\\]\\])`, "g");
    const parts = source.split(pattern);

    return parts.map((part, index) => {
        const match = /^\[\[([a-zA-Z0-9_]+)\]\]$/.exec(part);
        if (match && values[match[1]] !== undefined) {
            return <Fragment key={index}>{values[match[1]]}</Fragment>;
        }
        return <Fragment key={index}>{part}</Fragment>;
    });
}
