import { Theme } from "./presets";
import type { Settings } from "./host";
import { tr } from "./i18n";

const encoder = new TextEncoder();
/** Токен, которым подписываем, если свой не задан */
const FAKE_SECRET = "EMULATOR";

const toHex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], x => parseInt(x, 16));
const toBase64Url = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromBase64Url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));

const hmac = async (key: BufferSource, data: string) => {
	const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	return crypto.subtle.sign("HMAC", k, encoder.encode(data));
};

// ---------- ключ Ed25519 ----------

/** Публичные ключи Telegram из документации: по ним узнаём настоящие initData, вставленные вручную */
const TELEGRAM_KEYS = {
	"Telegram": "e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d",
	[tr("Telegram, тестовая среда")]: "40055058a4ee38156a06562e52eece92a771bcd8346a8c4615cb7376eddf72ec",
};

interface KeyPair { privateKey: CryptoKey; publicHex: string }
let keyPair: Promise<KeyPair> | undefined;

/** Свой ключ эмулятора: создаётся один раз и хранится в расширении */
export const emulatorKey = () => keyPair ??= navigator.locks.request("ed25519", async (): Promise<KeyPair> => {
	let { ed25519 } = await chrome.storage.local.get("ed25519") as { ed25519?: JsonWebKey };
	if (!ed25519) {
		const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]) as CryptoKeyPair;
		ed25519 = await crypto.subtle.exportKey("jwk", pair.privateKey);
		await chrome.storage.local.set({ ed25519 });
	}
	return {
		privateKey: await crypto.subtle.importKey("jwk", ed25519, "Ed25519", false, ["sign"]),
		publicHex: toHex(fromBase64Url(ed25519.x!)),
	};
}) as unknown as Promise<KeyPair>;

// ---------- подпись и проверка ----------

export type Fields = Record<string, string>;

const checkString = (fields: Fields, skip: string[]) =>
	Object.keys(fields).filter(k => !skip.includes(k)).sort().map(k => `${k}=${fields[k]}`).join("\n");
const thirdPartyString = (fields: Fields, id: string) => `${id}:WebAppData\n${checkString(fields, ["hash", "signature"])}`;

export const botId = (s: Settings) => s.botToken.split(":")[0] || s.botId || "0";
const token = (s: Settings) => s.botToken || `${botId(s)}:${FAKE_SECRET}`;

const computeHash = async (fields: Fields, s: Settings) =>
	toHex(await hmac(await hmac(encoder.encode("WebAppData"), token(s)), checkString(fields, ["hash"])));

/** Заново ставит signature и hash. Порядок важен: hash считается и по полю signature */
export const signFields = async (source: Fields, s: Settings): Promise<Fields> => {
	const { hash: _h, signature: _s, ...fields } = source;
	const { privateKey } = await emulatorKey();
	fields.signature = toBase64Url(await crypto.subtle.sign("Ed25519", privateKey, encoder.encode(thirdPartyString(fields, botId(s)))));
	fields.hash = await computeHash(fields, s);
	return fields;
};

export const serialize = (fields: Fields) => Object.entries(fields).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
export const parseInitData = (raw: string): Fields => Object.fromEntries(new URLSearchParams(raw.trim()));

export interface Check { hash: boolean; signedBy: string | null; age: number | null }

export const checkInitData = async (raw: string, s: Settings): Promise<Check> => {
	const fields = parseInitData(raw);
	let signedBy: string | null = null;
	const keys = { [tr("ключ эмулятора")]: (await emulatorKey()).publicHex, ...TELEGRAM_KEYS };
	for (const [name, hex] of Object.entries(keys)) {
		try {
			const key = await crypto.subtle.importKey("raw", fromHex(hex), "Ed25519", false, ["verify"]);
			if (await crypto.subtle.verify("Ed25519", key, fromBase64Url(fields.signature ?? ""), encoder.encode(thirdPartyString(fields, botId(s))))) signedBy = name;
		} catch {
			// signature не base64url
		}
	}
	const date = Number(fields.auth_date);
	return { hash: fields.hash === await computeHash(fields, s), signedBy, age: date ? Math.floor(Date.now() / 1000) - date : null };
};

// ---------- состав данных ----------

/** Что приходит в приложение, зависит от того, откуда его открыли (core.telegram.org/bots/webapps) */
export const LAUNCH_MODES = {
	inline: tr("Кнопка под сообщением / меню бота"),
	direct: tr("Прямая ссылка / Main Mini App"),
	keyboard: tr("Кнопка клавиатуры (sendData)"),
	inlineQuery: tr("Инлайн-режим"),
	attachment: tr("Меню вложений"),
	joinRequest: tr("Заявка на вступление в чат"),
};
export type LaunchMode = keyof typeof LAUNCH_MODES;

export const hasInitData = (mode: LaunchMode) => mode !== "keyboard" && mode !== "inlineQuery";
export const hasStartParam = (mode: LaunchMode) => mode === "direct" || mode === "attachment";

/** По префиксу прокси узнаёт идентификаторы эмулятора и не отправляет их в Telegram */
const queryId = (id: number) => `AAEmu${btoa(String(id)).replace(/[+/=]/g, "")}${Date.now().toString(36)}`;
/** Убирает пустые поля: Telegram их не присылает */
const compact = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== "" && v !== false && v !== undefined));

export const generateFields = (s: Settings, canWrite: boolean): Fields => {
	const mode = s.launchMode, fields: Fields = {};
	const { id, first_name, last_name, ...rest } = s.user;
	if (mode === "inline" || mode === "attachment") fields.query_id = queryId(id);
	if (mode === "joinRequest") fields.chat_join_request_query_id = queryId(id);
	fields.user = JSON.stringify({
		id, first_name, last_name,
		...compact({ ...rest, added_to_attachment_menu: mode === "attachment", allows_write_to_pm: canWrite }),
	});
	if (mode === "attachment" && s.chat.type === "private") fields.receiver = JSON.stringify(compact(s.receiver));
	else if (mode === "attachment" || mode === "joinRequest") {
		// Фото чата, по документации, приходит только из меню вложений
		const { photo_url, ...chat } = s.chat;
		fields.chat = JSON.stringify(compact({ ...chat, type: chat.type === "private" ? "supergroup" : chat.type, photo_url: mode === "attachment" ? photo_url : "" }));
	}
	if (mode === "attachment" && s.canSendAfter) fields.can_send_after = String(s.canSendAfter);
	if (mode === "direct") {
		fields.chat_type = s.chatType;
		fields.chat_instance = "-3788475317572404878";
	}
	if (hasStartParam(mode) && s.startParam) fields.start_param = s.startParam;
	fields.auth_date = String(Math.floor(Date.now() / 1000) - s.authAge);
	return fields;
};

const corrupt = (v: string) => (v[0] === "0" ? "1" : "0") + v.slice(1);

export const generateInitData = async (s: Settings, canWrite: boolean) => {
	const fields = await signFields(generateFields(s, canWrite), s);
	if (s.badSignature) {
		fields.signature = corrupt(fields.signature);
		fields.hash = await computeHash(fields, s);
	}
	if (s.badHash) fields.hash = corrupt(fields.hash);
	return serialize(fields);
};

export const buildInitData = async (s: Settings, canWrite: boolean) =>
	s.manualInitData ? s.initData.trim() : hasInitData(s.launchMode) ? generateInitData(s, canWrite) : "";

export const buildContact = async (s: Settings) => serialize(await signFields({
	contact: JSON.stringify({ user_id: s.user.id, phone_number: s.phone, first_name: s.user.first_name, last_name: s.user.last_name }),
	auth_date: String(Math.floor(Date.now() / 1000)),
}, s));

// ---------- адрес запуска ----------

/** Убирает параметры прошлого запуска, если адрес скопировали вместе с ними */
export const cleanUrl = (raw: string) => {
	const url = new URL(raw);
	url.searchParams.delete("tgWebAppStartParam");
	const i = url.hash.search(/[#?&]tgWebApp/);
	if (i >= 0) url.hash = url.hash.slice(0, i);
	return url.href;
};

export const buildLaunchUrl = async (raw: string, s: Settings, theme: Theme, canWrite: boolean) => {
	const url = new URL(cleanUrl(raw));
	const initData = await buildInitData(s, canWrite);
	const startParam = s.manualInitData ? parseInitData(initData).start_param : hasStartParam(s.launchMode) ? s.startParam : "";
	if (startParam) url.searchParams.set("tgWebAppStartParam", startParam);
	const params: Record<string, string> = {
		...(initData && { tgWebAppData: initData }),
		tgWebAppVersion: s.version,
		tgWebAppPlatform: s.platform,
		tgWebAppThemeParams: JSON.stringify(theme),
	};
	if (startParam) params.tgWebAppStartParam = startParam;
	if (s.botInline) params.tgWebAppBotInline = "1";
	if (s.startMode === "fullscreen") params.tgWebAppFullscreen = "1";
	const add = serialize(params);
	// Те же правила склейки с хешем приложения, что у Telegram
	const hash = url.hash.slice(1);
	url.hash = "";
	const sep = !hash ? "" : /[=?]/.test(hash) ? "&" : "?";
	return `${url.href.replace(/#$/, "")}#${hash}${sep}${add}`;
};
