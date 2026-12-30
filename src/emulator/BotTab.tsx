import { useEffect, useState } from "react";
import clsx from "clsx";
import { callBot, DEFAULT_PROXY, isToken, localName, proxyBase } from "./bot";
import { CheckBox, Field, Select, set, Text } from "./controls";
import { host, Settings } from "./host";
import { hasAccess, requestAccess } from "./network";
import styles from "./index.module.scss";
import { tr } from "./i18n";

/** Токен, для которого уже загружены данные бота: вкладку могут открывать много раз */
let connected = "";

const METHODS = ["sendMessage", "createInvoiceLink", "savePreparedInlineMessage", "setChatMenuButton", "getWebhookInfo", "deleteWebhook", "getMyCommands", "getChat", "getMe", "getMyName"];
const template = (method: string, user: number) => JSON.stringify(({
	sendMessage: { chat_id: user, text: tr("Привет из эмулятора"), reply_markup: { inline_keyboard: [[{ text: tr("Открыть"), web_app: { url: "https://example.com" } }]] } },
	createInvoiceLink: { title: tr("Тест"), description: tr("Тестовый счёт"), payload: "order-1", currency: "XTR", prices: [{ label: tr("Товар"), amount: 1 }] },
	savePreparedInlineMessage: { user_id: user, result: { type: "article", id: "1", title: tr("Тест"), input_message_content: { message_text: tr("Привет") } }, allow_user_chats: true },
	setChatMenuButton: { chat_id: user, menu_button: { type: "web_app", text: tr("Открыть"), web_app: { url: "https://example.com" } } },
	getChat: { chat_id: user },
} as Record<string, object>)[method] ?? {}, null, 2);

const BotTab = () => {
	const s = host.settings;
	const [method, setMethod] = useState("sendMessage");
	const [params, setParams] = useState(() => template("sendMessage", s.user.id));
	const [answer, setAnswer] = useState("");
	const [message, setMessage] = useState("/start");
	const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null);

	const attempt = async (act: () => Promise<string>) => {
		setStatus({ text: tr("Запрос…") });
		try {
			setStatus({ text: await act() });
		} catch (e) {
			setStatus({ text: e instanceof Error ? e.message : String(e), bad: true });
		}
	};
	const connect = () => attempt(async () => {
		const me = await callBot(s, "getMe");
		connected = s.botToken;
		const hook = await callBot(s, "getWebhookInfo");
		// getMe отдаёт только общее имя, а в шапке Telegram пишет имя на языке пользователя
		const name = await localName(s).catch(() => "") || me.first_name;
		set({ botName: name, botNameAuto: name, botUsername: me.username, botInline: !!me.supports_inline_queries, webhookUrl: host.settings.webhookUrl || hook.url });
		return tr("Подключён @{0}. {1}", me.username, hook.url ? `Webhook: ${hook.url}` : tr("Webhook не задан, бот работает через getUpdates."));
	});
	// Достаточно ввести токен: бот подключается сам
	useEffect(() => {
		if (!isToken(s.botToken) || s.botToken === connected) return;
		const timer = setTimeout(connect, 500);
		return () => clearTimeout(timer);
	}, [s.botToken]);
	const loadUser = () => attempt(async () => {
		const c = await callBot(s, "getChat", { chat_id: s.user.id });
		set({ user: { ...host.settings.user, first_name: c.first_name ?? "", last_name: c.last_name ?? "", username: c.username ?? "" } });
		return tr("Профиль загружен: {0}", c.first_name);
	});
	const call = async () => {
		setAnswer("…");
		try {
			setAnswer(JSON.stringify(await callBot(s, method.trim(), params.trim() ? JSON.parse(params) : {}), null, 2));
		} catch (e) {
			setAnswer(tr("Ошибка: {0}", e instanceof Error ? e.message : e));
		}
	};

	return <>
		<Text label={tr("Токен")} type="password" placeholder="123456:ABC…" value={s.botToken} onChange={botToken => set({ botToken: botToken.trim() })} />
		<div className={styles.row}>
			<button disabled={!s.botToken} onClick={connect}>{tr("Обновить данные бота")}</button>
			<button disabled={!s.botToken} onClick={loadUser}>{tr("Загрузить профиль по ID")}{" "}{s.user.id}</button>
		</div>
		{status && <p className={clsx(styles.verdict, status.bad && styles.bad)} data-testid="bot-status">{status.text}</p>}
		<p className={styles.hint}>{tr("Чтобы бот мог вам отвечать, укажите на вкладке «Запуск» свой настоящий Telegram ID и один раз напишите боту в Telegram. Токен хранится в памяти Chrome до закрытия браузера и на диск не пишется. Берите тестового бота.")}</p>
		<Text label={tr("Название")} value={s.botName} onChange={botName => set({ botName })} />
		<Text label="Username" value={s.botUsername} onChange={botUsername => set({ botUsername })} />
		<CheckBox label={tr("Inline-режим включён")} value={s.botInline} onChange={botInline => set({ botInline })} />

		<h3>{tr("События из Mini App в код бота")}</h3>
		<Select label={tr("Доставка")} value={s.delivery} onChange={v => set({ delivery: v as Settings["delivery"] })}
			options={[["off", tr("выключена")], ["proxy", tr("через прокси (polling)")], ["webhook", tr("на webhook")]]} />
		{s.delivery === "proxy" && <>
			<Text label={tr("Адрес прокси")} placeholder={DEFAULT_PROXY || "https://….workers.dev"} value={s.proxyUrl} onChange={proxyUrl => set({ proxyUrl })} />
			<Access url={proxyBase(s)} />
			<p className={clsx(styles.verdict, host.botLink !== "ok" && styles.bad)} data-testid="bot-link">
				{!proxyBase(s) ? tr("Укажите адрес прокси.") : !isToken(s.botToken) ? tr("Введите токен бота.") : host.botLink === "ok" ? tr("Прокси на связи.") : host.botLink || tr("Подключаюсь…")}
			</p>
			<p className={styles.hint}>{tr("В коде бота замените адрес API https://api.telegram.org на")}{" "}{proxyBase(s) || tr("адрес прокси")}{tr(". Токен и запросы бота проходят через этот прокси.")}</p>
			<button onClick={() => navigator.clipboard.writeText(proxyBase(s)).then(() => host.toast(tr("Адрес прокси скопирован")))}>{tr("Копировать адрес")}</button>
		</>}
		{s.delivery === "webhook" && <>
			<Text label={tr("Адрес webhook")} placeholder="http://localhost:3000/webhook" value={s.webhookUrl} onChange={webhookUrl => set({ webhookUrl: webhookUrl.trim() })} />
			<Access url={s.webhookUrl} />
			<Text label="secret_token" value={s.webhookSecret} onChange={webhookSecret => set({ webhookSecret })} />
		</>}
		{s.delivery !== "off" && (
			<form className={styles.row} onSubmit={e => { e.preventDefault(); if (message.trim()) host.sendText(message.trim()); }}>
				<input aria-label={tr("Сообщение боту")} value={message} onChange={e => setMessage(e.target.value)} />
				<button disabled={!s.botToken}>{tr("Написать боту")}</button>
			</form>
		)}

		<h3>{tr("Вызвать метод Bot API")}</h3>
		<Field label={tr("Метод")}><input list="bot-methods" value={method} onChange={e => {
			setMethod(e.target.value);
			if (METHODS.includes(e.target.value)) setParams(template(e.target.value, s.user.id));
		}} /></Field>
		<datalist id="bot-methods">{METHODS.map(m => <option key={m} value={m} />)}</datalist>
		<textarea aria-label={tr("Параметры метода")} rows={8} spellCheck={false} value={params} onChange={e => setParams(e.target.value)} />
		<button disabled={!s.botToken || !method.trim()} onClick={call}>{tr("Вызвать")}</button>
		{answer && <div className={styles.initField}><pre data-testid="bot-answer">{answer}</pre></div>}
	</>;
};

/** Прокси и webhook на чужом сайте недоступны, пока пользователь не разрешит */
function Access({ url }: { url: string }) {
	const [need, setNeed] = useState(false);
	const valid = /^https?:\/\/[^/\s]+/.test(url);
	useEffect(() => {
		let live = true;
		if (!valid) setNeed(false);
		else hasAccess(url).then(ok => { if (live) setNeed(!ok); }, () => { if (live) setNeed(false); });
		return () => { live = false; };
	}, [url]);
	if (!need) return null;
	return <button onClick={() => requestAccess(url).then(ok => { if (ok) setNeed(false); })}>{tr("Разрешить доступ к {0}", new URL(url).hostname)}</button>;
}

export default BotTab;
