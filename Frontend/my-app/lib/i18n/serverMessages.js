import { translate } from "./core";

// Бэкенд отвечает сообщениями об ошибках на русском языке.
// Переводим известные сообщения на выбранный язык, неизвестные оставляем как есть.
const EXACT = {
    "Неверный логин или пароль": "server.invalidCredentials",
    "Логин занят": "server.usernameTaken",
    "Почта занята": "server.emailTaken",
    "Логин должен быть от 3 до 50 символов": "server.usernameLength",
    "Логин может содержать только буквы, цифры, точку, дефис и подчёркивание": "server.usernameChars",
    "Некорректный адрес почты": "server.invalidEmail",
    "Пароль должен быть не короче 8 символов": "server.passwordMin8",
    "Пароль должен быть не короче 4 символов": "server.passwordMin4",
    "Пароль не должен превышать 72 байт": "server.passwordMaxBytes",
    "Пароль не должен превышать 72 байта": "server.passwordMaxBytes",
    "Пароль не должен превышать 128 символов": "server.passwordMax128",
    "Файл не найден": "server.fileNotFound",
    "Такого файла нет": "server.fileNotFound",
    "Нет доступа к этому файлу": "server.fileAccessDenied",
    "Новое имя не может быть пустым": "server.nameEmpty",
    "Пустой запрос": "server.emptyRequest",
    "Файл защищён паролем — введите пароль": "server.filePasswordRequired",
    "Неверный пароль": "server.wrongPassword",
    "Лимит скачиваний файла исчерпан": "server.downloadLimitReached",
    "Ссылка не найдена или срок её действия истёк": "server.linkNotFound",
    "Срок действия ссылки должен быть больше нуля": "server.linkTtlPositive",
    "Срок действия ссылки не может превышать 525600 минут (1 год)": "server.linkTtlMax",
    "Срок хранения файла истёк": "server.fileExpired",
    "Укажите срок хранения файла в минутах": "server.ttlRequired",
    "Срок хранения не может превышать 525600 минут (1 год)": "server.ttlMax",
    "Слишком много неверных попыток ввода пароля — попробуйте позже": "server.tooManyPasswordAttempts",
    "Лимит скачиваний должен быть больше нуля": "server.downloadLimitPositive",
    "Пользователь не найден": "server.userNotFound",
    "Неизвестный тариф подписки": "server.unknownPlan",
    "Сервис загрузки временно недоступен": "server.downloaderUnavailable",
    "Файл не загружен": "server.fileNotUploaded",
};

const PATTERNS = [
    {
        re: /^Слишком большой лимит скачиваний \(максимум (\d+)\)$/,
        key: "server.downloadLimitTooBig",
        vars: (match) => ({ max: match[1] }),
    },
    {
        re: /^Файл больше лимита тарифа «(.+)» \(до ([^)]+)\)\. Оформите подписку в личном кабинете, чтобы увеличить лимит\.$/,
        key: "server.planFileTooLarge",
        vars: (match) => ({ plan: match[1], size: match[2] }),
    },
    {
        re: /^Достигнут лимит количества файлов на тарифе «(.+)» \((\d+)\)\. Удалите ненужные файлы или оформите подписку в личном кабинете\.$/,
        key: "server.planFileCount",
        vars: (match) => ({ plan: match[1], max: match[2] }),
    },
];

export function localizeServerMessage(message, language) {
    if (!message) return message;
    const text = String(message).trim();
    if (!text) return message;

    const exactKey = EXACT[text];
    if (exactKey) return translate(language, exactKey);

    for (const pattern of PATTERNS) {
        const match = text.match(pattern.re);
        if (match) return translate(language, pattern.key, pattern.vars(match));
    }

    return message;
}
