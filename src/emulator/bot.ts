import type { Settings } from "./host";
import { tr } from "./i18n";

export interface BotEvent {
	type: "call" | "intercepted";
	method: string;
	params: Record<string, any>;
	ok?: boolean;
	error?: string;
}

const API = "https://api.telegram.org";
/** Адрес, вшитый при сборке: PROXY_URL=https://… yarn build */
export const DEFAULT_PROXY = process.env.PROXY_URL ?? "";
/** Пустая настройка означает адрес из сборки: после его смены ничего править не нужно */
export const proxyBase = (s: Settings) => (s.proxyUrl.trim() || DEFAULT_PROXY).replace(/\/+$/, "");

/** Вызывает метод Bot API от имени бота */
export const callBot = async (s: Settings, method: string, params: object = {}): Promise<any> => {
	if (!s.botToken) throw new Error(tr("Сначала укажите токен бота"));
	const base = s.delivery === "proxy" ? proxyBase(s) : API;
	const r = await fetch(`${base}/bot${s.botToken}/${method}`, {
		method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(params),
	});
	const data = await r.json();
	if (!data.ok) throw new Error(data.description ?? `HTTP ${r.status}`);
	return data.result;
};

/** Язык пользователя так, как его понимает getMyName: две буквы, без региона */
export const nameLang = (s: Settings) => s.user.language_code.toLowerCase().split("-")[0];
/** Имя бота, которое Telegram показывает пользователю с таким языком */
export const localName = async (s: Settings): Promise<string> =>
	(await callBot(s, "getMyName", { language_code: nameLang(s) })).name || (await callBot(s, "getMyName")).name;

const proxy = async (s: Settings, path: string, body?: object, signal?: AbortSignal) => {
	const r = await fetch(proxyBase(s) + path, {
		method: body ? "POST" : "GET", headers: { "x-emulator-token": s.botToken }, body: body && JSON.stringify(body), signal,
	});
	if (!r.ok) throw new Error(tr("прокси: HTTP {0}", r.status));
	return r.json();
};

export const linked = (s: Settings) => isToken(s.botToken) && s.delivery === "proxy" && !!proxyBase(s);

export const getRecord = async (s: Settings, kind: "invoice" | "message" | "button", id: string) =>
	linked(s) ? proxy(s, `/emulator/record?kind=${kind}&id=${encodeURIComponent(id)}`).catch(() => null) : null;

export const checkout = (s: Settings, query: object): Promise<{ ok: boolean; error_message?: string }> => proxy(s, "/emulator/checkout", query);

export const isToken = (token: string) => /^\d+:[\w-]{8,}$/.test(token);

const sha256 = async (text: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
	.map(b => b.toString(16).padStart(2, "0")).join("");

export const listen = async (s: Settings, signal: AbortSignal, onEvent: (e: BotEvent) => void, onState: (error: string | null) => void) => {
	const base = proxyBase(s);
	while (!signal.aborted) {
		try {
			// Обычным запросом проверяем токен: по ошибке WebSocket причину не узнать
			const r = await fetch(`${base}/emulator/connect`, { headers: { "x-emulator-token": s.botToken }, signal });
			if (!r.ok) throw new Error(r.status === 401 || r.status === 404 ? tr("Telegram не признал этот токен") : tr("Прокси ответил HTTP {0}", r.status));
			const ws = new WebSocket(`${base.replace(/^http/, "ws")}/emulator/ws`, ["emulator", await sha256(s.botToken)]);
			const close = () => ws.close();
			signal.addEventListener("abort", close);
			const ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send("ping"), 30000);
			await new Promise<void>(done => {
				ws.onopen = () => { if (!signal.aborted) onState(null); };
				ws.onmessage = e => { if (e.data !== "pong" && !signal.aborted) onEvent(JSON.parse(e.data)); };
				ws.onclose = () => done();
			});
			clearInterval(ping);
			signal.removeEventListener("abort", close);
			if (!signal.aborted) onState(tr("Связь с прокси прервалась, переподключаюсь…"));
		} catch (e) {
			if (signal.aborted) return;
			onState(e instanceof TypeError ? tr("Прокси {0} не отвечает", base) : (e as Error).message);
		}
		await new Promise(done => setTimeout(done, 3000));
	}
};

const from = ({ user: u }: Settings) => ({
	id: u.id, is_bot: false, first_name: u.first_name,
	...(u.last_name && { last_name: u.last_name }), ...(u.username && { username: u.username }),
	...(u.language_code && { language_code: u.language_code }), ...(u.is_premium && { is_premium: true }),
});

export const userMessage = (s: Settings, content: object) => {
	const { id, first_name, last_name, username } = s.user;
	return {
		message: {
			message_id: Math.floor(Math.random() * 1e9), date: Math.floor(Date.now() / 1000), from: from(s),
			chat: { id, type: "private", first_name, ...(last_name && { last_name }), ...(username && { username }) },
			...content,
		},
	};
};

export const checkoutQuery = (s: Settings, invoice: any) => ({
	id: `AAEmuCheckout${Date.now()}`, from: from(s), currency: invoice.currency, total_amount: totalAmount(invoice), invoice_payload: invoice.payload,
});
export const totalAmount = (invoice: any): number => (invoice.prices ?? []).reduce((sum: number, p: any) => sum + Number(p.amount), 0);

/** Отдаёт боту обновление. false означает, что доставка выключена */
export const deliver = async (s: Settings, update: object): Promise<boolean> => {
	if (!s.botToken || s.delivery === "off") return false;
	if (s.delivery === "proxy") {
		await proxy(s, "/emulator/update", update);
		return true;
	}
	if (!s.webhookUrl) throw new Error(tr("Не указан адрес webhook"));
	const r = await fetch(s.webhookUrl, {
		method: "POST",
		headers: { "content-type": "application/json", ...(s.webhookSecret && { "x-telegram-bot-api-secret-token": s.webhookSecret }) },
		body: JSON.stringify({ update_id: Math.floor(Date.now() / 1000), ...update }),
	});
	if (!r.ok) throw new Error(tr("webhook ответил HTTP {0}", r.status));
	// Бот может вызвать метод прямо в ответе на webhook
	const reply = await r.json().catch(() => null);
	if (reply?.method) {
		const { method, ...params } = reply;
		await callBot(s, method, params);
	}
	return true;
};
