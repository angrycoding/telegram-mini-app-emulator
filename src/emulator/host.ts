import { BotEvent, checkout, checkoutQuery, DEFAULT_PROXY, deliver, getRecord, isToken, linked, listen, localName, nameLang, proxyBase, totalAmount, userMessage } from "./bot";
import type { Network, Sleep } from "../conditions";
import { applyNetworkRules, applyOffline, hasAccess, registerBridge, requestAccess } from "./network";
import { buildContact, buildLaunchUrl, cleanUrl, LaunchMode } from "./launch";
import type { Field, FromApp, Level, ToApp, Value } from "../console";
import { DEVICES, isMobile, isWeb, METHOD_SINCE, Scheme, Theme, themeFor, userAgent, versionAtLeast } from "./presets";
import { RU, tr } from "./i18n";
import { applyDefaultFont, phoneFont } from "./fonts";

export interface Settings {
	device: string;
	platform: "ios" | "android" | "tdesktop" | "macos" | "weba" | "webk";
	version: string;
	scheme: Scheme;
	colors: Record<Scheme, Theme>;
	/** Тема как в системе: scheme меняется вслед за ней */
	autoScheme: boolean;
	/** Как повёрнут интерфейс */
	landscape: boolean;
	/** Блокировка поворота в шторке телефона */
	rotationLock: boolean;
	/** Телефон повернули при заблокированной ориентации: он лежит боком, а интерфейс не перестроился */
	tilted: boolean;
	/** Язык системы (BCP 47), пусто значит как в Chrome */
	lang: string;
	/** auto: прямая ссылка открывается развёрнутой, остальное в половину экрана */
	startMode: "auto" | "compact" | "expanded" | "fullscreen";
	/** Низ экрана на Android: полоска жестов или три кнопки */
	navigation: "gestures" | "buttons";
	/** Показывать клавиатуру, когда касаются поля ввода */
	autoKeyboard: boolean;
	/** Рисовать корпус вокруг экрана */
	frame: boolean;
	emulateUA: boolean;
	performance: "LOW" | "AVERAGE" | "HIGH";
	homeScreenUnknown: boolean;
	/** Свёрнутое приложение засыпает: таймеры стоят, соединения оборваны */
	sleepMinimized: Sleep;
	originGuard: boolean;
	botName: string;
	/** Имя, полученное из Telegram. Если botName другое, его вписали руками */
	botNameAuto: string;
	botUsername: string;
	botToken: string;
	botId: string;
	botInline: boolean;
	/** Как события из Mini App попадают в код бота */
	delivery: "off" | "proxy" | "webhook";
	proxyUrl: string;
	webhookUrl: string;
	webhookSecret: string;
	user: { id: number; first_name: string; last_name: string; username: string; language_code: string; is_premium: boolean; photo_url: string };
	phone: string;
	launchMode: LaunchMode;
	startParam: string;
	chatType: string;
	/** Чат для меню вложений и заявки; private означает личный чат с receiver */
	chat: { id: number; type: string; title: string; username: string; photo_url: string };
	receiver: { id: number; first_name: string; last_name: string; username: string; is_bot: boolean; is_premium: boolean; photo_url: string };
	canSendAfter: number;
	/** Сколько секунд назад «выдан» initData */
	authAge: number;
	badHash: boolean;
	badSignature: boolean;
	manualInitData: boolean;
	initData: string;
	location: { available: boolean; latitude: number; longitude: number; altitude: number; speed: number; course: number; accuracy: number };
	biometry: "" | "finger" | "face";
	sensors: boolean;
	/** Ответы Serverless.call; text — JSON результата или ошибки */
	serverless: { name: string; ok: boolean; text: string }[];
	/** Заставка из BotFather: пустой цвет значит «не задан» */
	splash: { icon: string; background: string; backgroundDark: string; header: string; headerDark: string };
}

const systemDark = matchMedia("(prefers-color-scheme: dark)");
const systemScheme = (): Scheme => systemDark.matches ? "dark" : "light";

const DEFAULTS: Settings = {
	device: "iphone16pro", platform: "ios", version: "10.1", scheme: systemScheme(), autoScheme: true, colors: { light: {}, dark: {} },
	landscape: false, rotationLock: false, tilted: false, lang: "", navigation: "gestures", frame: true, autoKeyboard: true, startMode: "auto", emulateUA: true, performance: "HIGH", homeScreenUnknown: false, sleepMinimized: "", originGuard: true,
	botName: "Test Bot", botNameAuto: "", botUsername: "test_bot", botToken: "", botId: "123456789", botInline: true,
	delivery: DEFAULT_PROXY ? "proxy" : "off", proxyUrl: "", webhookUrl: "", webhookSecret: "",
	user: { id: 99281932, first_name: tr("Иван"), last_name: tr("Петров"), username: "ivan_petrov", language_code: RU ? "ru" : "en", is_premium: false, photo_url: "" },
	phone: "79991234567", launchMode: "inline", startParam: "", chatType: "sender",
	chat: { id: -1001234567890, type: "supergroup", title: tr("Тестовая группа"), username: "test_group", photo_url: "" },
	receiver: { id: 77001122, first_name: tr("Мария"), last_name: "", username: "maria", is_bot: false, is_premium: false, photo_url: "" },
	canSendAfter: 0, authAge: 0, badHash: false, badSignature: false, manualInitData: false, initData: "",
	location: { available: true, latitude: 55.7558, longitude: 37.6173, altitude: 156, speed: 0, course: 0, accuracy: 10 },
	biometry: "face", sensors: true, serverless: [],
	splash: { icon: "", background: "", backgroundDark: "", header: "", headerDark: "" },
};

export type MediaAccess = "not_requested" | "granted" | "denied" | "unavailable";

/** То, что в Telegram хранится между запусками приложения у пары «бот + пользователь» */
export interface Data {
	cloud: Record<string, string>;
	device: Record<string, string>;
	secure: Record<string, string>;
	/** Секреты «с прошлого телефона»: доступны только через restoreItem */
	secureBackup: Record<string, string>;
	writeAccess: boolean;
	emojiAccess: boolean;
	contactShared: boolean;
	onHomeScreen: boolean;
	locationAccess: boolean | null;
	biometryAccess: boolean | null;
	biometryToken: string;
	camera: MediaAccess;
	microphone: MediaAccess;
}

const NO_DATA: Data = {
	cloud: {}, device: {}, secure: {}, secureBackup: {}, writeAccess: false, emojiAccess: false, contactShared: false,
	onHomeScreen: false, locationAccess: null, biometryAccess: null, biometryToken: "",
	camera: "not_requested", microphone: "not_requested",
};

export interface BottomButton {
	is_visible: boolean;
	is_active: boolean;
	is_progress_visible: boolean;
	text: string;
	color: string;
	text_color: string;
	has_shine_effect: boolean;
	icon_custom_emoji_id?: string;
	position?: "left" | "right" | "top" | "bottom";
}

export interface Insets { top: number; bottom: number; left: number; right: number }

export interface Sheet {
	id: number;
	title?: string;
	text?: string;
	image?: string;
	input?: { label: string; value: string };
	/** act возвращает true, если окно должно остаться открытым */
	buttons: { text: string; kind?: "primary" | "danger"; act: (input: string) => unknown }[];
	/** Закрытие мимо кнопок */
	dismiss?: () => void;
	/** Рисовать как системный popup по центру, а не шторку */
	popup?: boolean;
	/** Ошибки из документации, которые можно вернуть вместо ответа */
	errors?: { codes: string[]; act: (code: string) => void };
	tag?: string;
}

export interface LogEntry {
	id: number;
	time: number;
	/** log: console приложения, cmd и res: команда из консоли эмулятора и её результат */
	dir: "in" | "out" | "sys" | "bot" | "log" | "cmd" | "res";
	type: string;
	data?: unknown;
	warn?: boolean;
	level?: Level;
	args?: Value[];
	count: number;
}

const HIDDEN_BUTTON: BottomButton = {
	is_visible: false, is_active: true, is_progress_visible: false, text: "", color: "#2481cc", text_color: "#ffffff", has_shine_effect: false,
};

const newRuntime = () => ({
	open: false,
	src: "",
	frameName: "",
	launch: 0,
	ready: false,
	/** Подержать заставку, чтобы её рассмотреть */
	splash: false,
	/** Свой цвет заставки: приложение его не перекрашивает */
	splashBackground: "",
	/** Когда пользователь последний раз касался приложения или кнопок Telegram; 0, если касание уже потрачено */
	lastTap: 0,
	/** Приложение прислало хотя бы одно событие, то есть SDK подключён */
	connected: false,
	/** Доступ к камере или микрофону выдан, но заработает после перезагрузки (Telegram Web) */
	mediaReload: false,
	minimized: false,
	asleep: "" as Sleep,
	expanded: true,
	fullscreen: false,
	/** Высота шторки во время перетаскивания */
	dragHeight: null as number | null,
	keyboard: false,
	header: "bg_color",
	background: "",
	bottomBar: "",
	backButton: false,
	settingsButton: false,
	closingConfirmation: false,
	verticalSwipes: true,
	orientationLocked: false,
	/** Метка сборки моста внутри приложения */
	bridge: undefined as string | undefined,
	/** Поле приложения, в котором стоит курсор */
	field: null as Field | null,
	main: HIDDEN_BUTTON,
	secondary: { ...HIDDEN_BUTTON, position: "left" } as BottomButton,
	sheets: [] as Sheet[],
	haptic: { n: 0, kind: "" },
	/** Настройки, с которыми приложение запущено: чтобы подсказать про перезапуск */
	launchKey: "",
});

/**
 * Что Telegram молча пропускает без недавнего касания. Телефоны: по исходникам Telegram для Android и iOS, 10 секунд.
 * Компьютер и веб: по core.telegram.org/api/web-events, 1 секунда.
 */
const LINKS = ["open_link", "open_tg_link"];
const NEEDS_TAP: Partial<Record<Settings["platform"], string[]>> = {
	android: [...LINKS, "biometry_open_settings", "open_location_settings", "share_to_story", "add_to_home_screen", "set_emoji_status",
		"request_emoji_status_access", "request_file_download", "send_prepared_message"],
	ios: ["open_link", "biometry_open_settings", "open_location_settings"],
};
/** Одного касания хватает на один такой вызов */
const SPENDS_TAP = [...LINKS, "biometry_open_settings", "open_location_settings", "share_to_story"];

type SensorName = "accelerometer" | "gyroscope" | "device_orientation";
const G = 9.81, RAD = Math.PI / 180;
/** Высота панели с тремя кнопками Android */
const NAV_BUTTONS = 48;
export const HEADER = 56;

class Host {
	url = "";
	/** Сайт, к которому Chrome ещё не дал доступ */
	locked = "";
	settings = DEFAULTS;
	data = NO_DATA;
	rt = newRuntime();
	log: LogEntry[] = [];
	toasts: { id: number; text: string; link?: string }[] = [];
	orientation = { alpha: 0, beta: 45, gamma: 0 };
	/** Отступы, заданные из теста вместо отступов устройства */
	insets: { safe?: Partial<Insets>; content?: Partial<Insets> } = {};
	/** Сеть телефона. Не сохраняется: после перезагрузки эмулятора интернет снова есть */
	network: Network = "online";
	/** Показывать ли подпись вибрации: на снимках из тестов она мешает */
	haptics = true;
	frame: HTMLIFrameElement | null = null;
	/** "ok", текст ошибки или "", пока связи с прокси нет */
	botLink = "";
	private linkKey = "";
	private linkAbort = new AbortController();

	private networkReady: Promise<unknown> = Promise.resolve();
	private acks = new Map<number, () => void>();
	private version = 0;
	private seq = 1;
	private listeners = new Set<() => void>();
	private nameTimer = 0;
	private sensorTimers = new Map<SensorName, number>();
	private lastOrientation = { ...this.orientation, t: 0 };
	private shakeUntil = 0;
	private sent = { viewport: "", safe: "", content: "" };
	private stableTimer = 0;
	private saveTimer = 0;
	private loadId = 0;

	subscribe = (cb: () => void) => {
		this.listeners.add(cb);
		return () => { this.listeners.delete(cb); };
	};
	getVersion = () => this.version;
	private changed() {
		this.version++;
		this.listeners.forEach(cb => cb());
	}

	// ---------- настройки и данные ----------

	private get dataKey() { return `data:${new URL(this.url).origin}:${this.settings.user.id}`; }

	/** Настройки свои у каждого origin: у разных приложений разные боты */
	async openUrl(raw: string) {
		const id = ++this.loadId;
		let url = raw.trim();
		if (!/^https?:\/\//i.test(url)) url = (/^(localhost|[\d.]+)(:|\/|$)/.test(url) ? "http://" : "https://") + url;
		try {
			url = cleanUrl(url);
		} catch {
			this.toast(tr("Неверный адрес: {0}", raw));
			return;
		}
		const { origin } = new URL(url), key = `settings:${origin}`, secretKey = `secret:${origin}`;
		const saved = (await chrome.storage.local.get(key))[key] as Partial<Settings> | undefined;
		const secret = (await chrome.storage.session.get(secretKey))[secretKey] as Partial<Settings> | undefined;
		if (id !== this.loadId) return;
		this.flush();
		this.url = url;
		this.settings = {
			...DEFAULTS, ...saved, ...secret,
			user: { ...DEFAULTS.user, ...saved?.user },
			chat: { ...DEFAULTS.chat, ...saved?.chat },
			receiver: { ...DEFAULTS.receiver, ...saved?.receiver },
			location: { ...DEFAULTS.location, ...saved?.location },
			splash: { ...DEFAULTS.splash, ...saved?.splash },
		};
		// В 2.1.0 это была галочка
		if (saved?.sleepMinimized as unknown === true) this.settings.sleepMinimized = "cut";
		// До появления системной темы тёмную выбирали только вручную: такой выбор сохраняем
		if (saved?.autoScheme === undefined && saved?.scheme === "dark") this.settings.autoScheme = false;
		if (this.settings.autoScheme) this.settings.scheme = systemScheme();
		if (saved?.botToken || saved?.webhookSecret) this.save();
		this.connectBot();
		await this.loadData();
		history.replaceState(null, "", `?url=${encodeURIComponent(url)}`);
		await this.start();
	}

	private async loadData() {
		const key = this.dataKey;
		this.data = { ...NO_DATA, ...((await chrome.storage.local.get(key))[key] as Partial<Data> | undefined) };
	}

	private flush() {
		if (!this.saveTimer) return;
		clearTimeout(this.saveTimer);
		this.saveTimer = 0;
		this.save();
	}

	/** Токен и секрет живут в памяти браузера и пропадают вместе с ним, на диск не пишутся */
	private save() {
		const { origin } = new URL(this.url), { botToken, webhookSecret, ...rest } = this.settings;
		chrome.storage.local.set({ [`settings:${origin}`]: rest });
		chrome.storage.session.set({ [`secret:${origin}`]: { botToken, webhookSecret } });
	}

	setSettings(patch: Partial<Settings>) {
		const prev = this.settings;
		if (patch.device) patch.platform = DEVICES[patch.device].platform;
		this.settings = { ...prev, ...patch };
		// Блокировку сняли, а телефон лежит боком: интерфейс догоняет
		if (this.settings.tilted && !this.rotationLocked) this.settings = { ...this.settings, tilted: false, landscape: !this.settings.landscape };
		if (this.url) {
			clearTimeout(this.saveTimer);
			this.saveTimer = window.setTimeout(() => this.flush(), 300);
		}
		this.connectBot();
		if (nameLang(this.settings) !== nameLang(prev)) this.renameBot();
		if (patch.scheme || patch.colors || (patch.platform && patch.platform !== prev.platform)) this.sendTheme();
		if (patch.sensors === false) for (const s of [...this.sensorTimers.keys()]) this.stopSensor(s);
		this.sync();
	}

	setTheme(theme: "system" | Scheme) {
		this.setSettings({ autoScheme: theme === "system", scheme: theme === "system" ? systemScheme() : theme });
	}
	/** По кругу: системная, противоположная ей, такая же вручную. Первое нажатие всегда меняет вид */
	nextTheme() {
		const { autoScheme, scheme } = this.settings, system = systemScheme();
		this.setTheme(autoScheme ? (system === "dark" ? "light" : "dark") : scheme !== system ? system : "system");
	}

	get rotationLocked() { return this.settings.rotationLock || this.rt.orientationLocked; }
	/** Повернуть сам телефон */
	rotate() {
		const { tilted, landscape } = this.settings;
		this.setSettings(this.rotationLocked ? { tilted: !tilted } : { landscape: !landscape });
	}

	// ---------- связь с ботом ----------

	private connectBot() {
		const s = this.settings;
		const key = linked(s) ? `${proxyBase(s)}|${s.botToken}` : "";
		if (key === this.linkKey) return;
		this.linkKey = key;
		this.linkAbort.abort();
		this.botLink = "";
		if (!key) return;
		this.linkAbort = new AbortController();
		listen(s, this.linkAbort.signal, e => this.botEvent(e), error => {
			if (this.botLink === (error ?? "ok")) return;
			this.botLink = error ?? "ok";
			this.changed();
		});
	}

	/** Сменился язык: у бота для него может быть своё имя. Вписанное руками не трогаем */
	private renameBot() {
		clearTimeout(this.nameTimer);
		this.nameTimer = window.setTimeout(async () => {
			const s = this.settings, auto = () => !!this.settings.botNameAuto && this.settings.botName === this.settings.botNameAuto;
			if (!isToken(s.botToken) || !auto()) return;
			const name = await localName(s).catch(() => "");
			if (name && auto() && this.settings.botToken === s.botToken && nameLang(this.settings) === nameLang(s)) this.setSettings({ botName: name, botNameAuto: name });
		}, 300);
	}

	/** Бот вызвал метод Bot API через прокси */
	private botEvent({ type, method, params, ok, error }: BotEvent) {
		this.note(method, error ? { ...params, [tr("ошибка")]: error } : params, ok === false, "bot");
		if (type === "intercepted" && method === "answerWebAppQuery") {
			const r = params.result ?? {};
			this.close(tr("бот вызвал answerWebAppQuery"));
			this.toast(tr("Отправлено от вашего имени: {0}", r.input_message_content?.message_text ?? r.title ?? r.type));
		} else if (type === "intercepted" && /JoinRequest/i.test(method)) {
			this.toast(tr("Бот ответил на заявку: {0}", JSON.stringify(params)));
		} else if (ok && /^send/.test(method) && String(params.chat_id) === String(this.settings.user.id)) {
			this.toast(tr("Бот прислал в Telegram: {0}", params.text ?? params.caption ?? method));
		}
	}

	/** Передаёт боту обновление так, будто его прислал Telegram */
	private async toBot(update: object): Promise<boolean> {
		try {
			const sent = await deliver(this.settings, update);
			if (sent) this.note(tr("update → бот"), update, false, "bot");
			return sent;
		} catch (e) {
			this.note("update_failed", String(e), true, "bot");
			this.toast(tr("Бот не получил событие: {0}", e instanceof Error ? e.message : e));
			return false;
		}
	}

	sendText(text: string) {
		const command = /^\/\w+/.exec(text)?.[0];
		return this.toBot(userMessage(this.settings, { text, ...(command && { entities: [{ type: "bot_command", offset: 0, length: command.length }] }) }));
	}

	/** Оплата счёта, созданного ботом: pre_checkout_query → ответ бота → successful_payment */
	private async pay(slug: string, invoice: any) {
		const s = this.settings, launch = this.rt.launch;
		const done = (status: string) => { if (this.rt.launch === launch) this.emit("invoice_closed", { slug, status }); };
		try {
			const query = checkoutQuery(s, invoice);
			this.note(tr("update → бот"), { pre_checkout_query: query }, false, "bot");
			const answer = await checkout(s, query);
			if (!answer.ok) {
				this.toast(tr("Платёж отклонён: {0}", answer.error_message ?? tr("бот ответил ok: false")));
				return done("failed");
			}
			await this.toBot(userMessage(s, {
				successful_payment: {
					currency: query.currency, total_amount: query.total_amount, invoice_payload: query.invoice_payload,
					telegram_payment_charge_id: `emulator-${Date.now()}`, provider_payment_charge_id: `emulator-${Date.now()}`,
				},
			}));
			done("paid");
		} catch (e) {
			this.note("payment_failed", String(e), true, "bot");
			done("failed");
		}
	}

	/** Показывает окно с тем, что бот подготовил заранее; без прокси record равен null */
	private withRecord(kind: "invoice" | "message" | "button", id: string, show: (record: any) => void) {
		if (!linked(this.settings)) return show(null);
		const launch = this.rt.launch;
		getRecord(this.settings, kind, id).then(r => { if (this.rt.open && this.rt.launch === launch) show(r); });
	}

	setData(patch: Partial<Data>) {
		this.data = { ...this.data, ...patch };
		chrome.storage.local.set({ [this.dataKey]: this.data });
		this.changed();
	}

	resetData() { this.setData(NO_DATA); }

	get theme(): Theme {
		const { platform, scheme, colors } = this.settings;
		return { ...themeFor(platform, scheme), ...colors[scheme] };
	}

	private launchKey() {
		const s = this.settings;
		return JSON.stringify([s.platform, s.platform === "android" && s.device, s.version, s.lang, s.emulateUA, s.performance, s.botToken, s.botId, s.botInline, s.user, s.launchMode, s.startParam,
			s.chatType, s.chat, s.receiver, s.canSendAfter, s.authAge, s.badHash, s.badSignature, s.manualInitData, s.manualInitData && s.initData, s.splash]);
	}
	get needsRestart() { return this.rt.open && this.rt.launchKey !== this.launchKey(); }

	// ---------- жизненный цикл ----------

	async start(splash = false) {
		if (!this.url) return;
		const id = ++this.loadId;
		const launch = this.rt.launch + 1;
		this.teardown();
		await this.loadData();
		this.locked = await hasAccess(this.url) ? "" : new URL(this.url).hostname;
		if (id !== this.loadId) return;
		if (this.locked) {
			this.rt = { ...newRuntime(), launch };
			return this.changed();
		}
		const s = this.settings;
		const ua = s.emulateUA ? userAgent(s.device, s.platform, s.performance) : undefined;
		try {
			await registerBridge();
			await applyNetworkRules(s.platform, ua, s.lang);
			await applyOffline(this.network === "offline");
		} catch (e) {
			this.note("network_rules_failed", String(e), true);
		}
		const src = await buildLaunchUrl(this.url, s, this.theme, this.data.writeAccess);
		if (id !== this.loadId) return;
		this.rt = {
			...newRuntime(),
			open: true, src, launch,
			frameName: "tg-emulator:" + JSON.stringify({ launch: `${Date.now()}-${launch}`, proxy: !isWeb(s.platform), ua, phone: isMobile(s.platform) ? s.platform : undefined, font: phoneFont(s.platform), lang: s.lang || undefined, ru: RU, network: this.network }),
			expanded: !isMobile(s.platform) || !this.opensCompact,
			fullscreen: s.startMode === "fullscreen",
			launchKey: this.launchKey(),
			splash, ...this.splashColors(),
		};
		if (splash) setTimeout(() => { if (this.rt.launch === launch) this.set({ splash: false }); }, 2500);
		this.sent = { viewport: "", safe: "", content: "" };
		if (this.settings.tilted) this.setSettings({});
		this.note("launch", { url: this.url, platform: s.platform, version: s.version });
		this.changed();
	}

	async unlock() {
		if (await requestAccess(this.url)) await this.start();
	}

	/** Цвета из BotFather действуют, пока приложение не задаст свои */
	private splashColors() {
		const { splash, scheme, platform } = this.settings, dark = scheme === "dark";
		// На Android светлый цвет в тёмной теме не подставляется, на iPhone подставляется
		const pick = (light: string, night: string) => dark ? night || (platform === "android" ? "" : light) : light;
		const background = pick(splash.background, splash.backgroundDark), header = pick(splash.header, splash.headerDark);
		return { ...(header && { header }), ...(background && { background, splashBackground: background, ...(platform === "android" && { bottomBar: background }) }) };
	}

	private teardown() {
		for (const s of [...this.sensorTimers.keys()]) this.stopSensor(s);
		clearTimeout(this.stableTimer);
	}

	close(reason: string) {
		if (!this.rt.open) return;
		this.teardown();
		this.rt = { ...newRuntime(), launch: this.rt.launch };
		this.note("closed", reason);
		if (this.settings.tilted) this.setSettings({});
	}

	/** Закрытие пользователем: крестик или свайп вниз */
	requestClose() {
		if (!this.rt.closingConfirmation) return this.close(tr("пользователь закрыл приложение"));
		this.ask({
			popup: true, tag: "close", title: this.settings.botName, text: tr("Внесённые изменения могут не сохраниться."),
			buttons: [
				{ text: tr("Отмена"), act: () => { } },
				{ text: tr("Закрыть"), kind: "danger", act: () => this.close(tr("пользователь подтвердил закрытие")) },
			],
		});
	}

	/** Системная кнопка «Назад» на Android: сначала убирает то, что открыто поверх приложения */
	systemBack() {
		const { rt } = this;
		if (rt.sheets.length) return this.answer(rt.sheets[0], null);
		if (!rt.open || rt.minimized) return;
		if (rt.keyboard) return this.set({ keyboard: false });
		if (rt.backButton) return this.emit("back_button_pressed");
		// Telegram для Android по этой кнопке сворачивает приложение, а не закрывает
		this.setMinimized(true);
	}

	/** Обещание выполнится, когда приложение получит событие и заснёт или проснётся */
	async setMinimized(minimized: boolean, sleep = this.settings.sleepMinimized) {
		if (this.rt.minimized === minimized) return;
		if (this.rt.asleep) {
			this.rt.asleep = "";
			void this.sendConditions();
		}
		this.set({ minimized });
		if (versionAtLeast(this.settings.version, "8.0")) this.emit("visibility_changed", { is_visible: !minimized });
		// Засыпает после события: приложение успевает сохранить данные
		if (minimized && sleep) this.set({ asleep: sleep });
		await this.sendConditions();
	}

	/** Обещание выполнится, когда новая сеть начнёт действовать внутри приложения */
	setNetwork(network: Network) {
		if (this.network !== network) {
			this.network = network;
			this.networkReady = Promise.all([this.sendConditions(), applyOffline(network === "offline")]);
			this.note("network", network);
			this.changed();
		}
		return this.networkReady;
	}

	private async sendConditions() {
		if (!this.rt.open || this.rt.bridge !== process.env.BRIDGE_BUILD) return;
		const ack = this.seq++;
		await new Promise<void>(done => {
			this.acks.set(ack, done);
			// Страница могла закрыться или зависнуть
			setTimeout(done, 2000);
			this.toApp({ conditions: { network: this.network, asleep: this.rt.asleep }, ack });
		});
		this.acks.delete(ack);
	}

	setInsets(insets: Host["insets"]) {
		this.insets = { ...this.insets, ...insets };
		this.sync();
	}

	set(patch: Partial<Host["rt"]>) {
		this.rt = { ...this.rt, ...patch };
		this.sync();
	}

	private get opensCompact() {
		const { startMode, launchMode } = this.settings;
		return startMode === "compact" || (startMode === "auto" && launchMode !== "direct");
	}
	/** Прямую ссылку без mode=compact пользователь не может свернуть до половины экрана */
	get canCollapse() { return this.settings.launchMode !== "direct" || this.opensCompact; }

	// ---------- геометрия ----------

	get layout() {
		const { settings: s, rt } = this;
		const d = DEVICES[s.device];
		const mobile = isMobile(d.platform);
		const land = mobile && s.landscape;
		let w = land ? d.height : d.width, h = land ? d.width : d.height;
		if (!mobile && rt.fullscreen) { w = 1024; h = 700; }
		const buttons = d.platform === "android" && s.navigation === "buttons";
		// В альбомной ориентации кнопки Android остаются у того же края телефона, то есть справа
		const system: Insets = land
			// iPhone в альбомной ориентации прячет строку состояния, Android оставляет её сверху
			? { top: d.platform === "android" ? 24 : 0, bottom: d.platform === "ios" ? d.bottom && 21 : buttons ? 0 : d.bottom, left: d.top, right: d.platform === "ios" ? d.top : buttons ? NAV_BUTTONS : 0 }
			: { top: d.top, bottom: buttons ? NAV_BUTTONS : d.bottom, left: 0, right: 0 };
		const nav = buttons ? "buttons" : mobile && system.bottom ? "gestures" : null;

		const { main, secondary } = rt;
		const both = main.is_visible && secondary.is_visible;
		const stacked = both && (secondary.position === "top" || secondary.position === "bottom");
		const any = main.is_visible || secondary.is_visible;
		const keyboard = rt.keyboard && mobile ? (land ? 190 : 290) : 0;
		const bar = any ? (stacked ? 124 : 66) + (keyboard ? 0 : system.bottom) : 0;

		const full = rt.fullscreen;
		const maxSheet = full ? h : h - system.top;
		const minSheet = Math.round(h * 0.6);
		const sheet = full ? h : rt.dragHeight ?? (rt.expanded ? maxSheet : minSheet);
		const header = full ? 0 : HEADER;
		// Telegram для Android (BotWebViewSheet.updateFullscreenLayout) сам отступает от системных панелей и сообщает
		// нулевые отступы; на полном экране приложение заходит под панели. Telegram для iOS отступает только сверху
		const pad: Insets = d.platform === "android" && !full ? { ...system, top: 0 } : { top: 0, bottom: 0, left: 0, right: 0 };
		const below = bar + keyboard || pad.bottom;
		const webview = Math.max(0, maxSheet - header - below);
		const visible = Math.max(0, Math.min(webview, sheet - header - below));

		const safe: Insets = {
			top: full ? system.top : 0,
			bottom: any || keyboard ? 0 : system.bottom - pad.bottom,
			left: system.left - pad.left, right: system.right - pad.right,
			...this.insets.safe,
		};
		const content: Insets = { top: full ? 46 : 0, bottom: 0, left: 0, right: 0, ...this.insets.content };
		return { w, h, mobile, land, tilted: mobile && s.tilted, nav, system, pad, header, bar, stacked, keyboard, sheet, maxSheet, minSheet, webview, visible, safe, content, webWidth: w - pad.left - pad.right };
	}

	/** Перерисовать и сообщить приложению об изменившейся геометрии */
	private sync() {
		if (this.rt.open && this.rt.connected) {
			const l = this.layout;
			const key = `${l.webWidth}x${l.visible}:${this.rt.expanded}`;
			if (key !== this.sent.viewport) this.sendViewport(false);
			this.sendInsets(false);
		}
		this.changed();
	}

	private sendViewport(force: boolean) {
		const send = (stable: boolean) => {
			const l = this.layout;
			this.sent.viewport = `${l.webWidth}x${l.visible}:${this.rt.expanded}`;
			this.emit("viewport_changed", { width: l.webWidth, height: l.visible, is_expanded: this.rt.expanded || this.rt.fullscreen, is_state_stable: stable });
		};
		clearTimeout(this.stableTimer);
		if (force) return send(true);
		send(false);
		const settle = () => {
			if (this.rt.dragHeight === null) send(true);
			else this.stableTimer = window.setTimeout(settle, 250);
		};
		this.stableTimer = window.setTimeout(settle, 250);
	}

	private sendInsets(force: boolean) {
		if (!versionAtLeast(this.settings.version, "8.0")) return;
		const { safe, content } = this.layout;
		if (force || JSON.stringify(safe) !== this.sent.safe) {
			this.sent.safe = JSON.stringify(safe);
			this.emit("safe_area_changed", safe);
		}
		if (force || JSON.stringify(content) !== this.sent.content) {
			this.sent.content = JSON.stringify(content);
			this.emit("content_safe_area_changed", content);
		}
	}

	private sendTheme() {
		if (this.rt.connected) this.emit("theme_changed", { theme_params: this.theme });
	}

	// ---------- журнал и сообщения ----------

	private note(type: string, data?: unknown, warn = false, dir: LogEntry["dir"] = "sys") {
		const last = this.log[this.log.length - 1];
		if (last && last.type === type && last.dir === dir && /^(accelerometer|gyroscope|device_orientation)_changed$/.test(type)) {
			this.log = [...this.log.slice(0, -1), { ...last, data, count: last.count + 1 }];
		} else {
			this.log = [...this.log.slice(-499), { id: this.seq++, time: Date.now(), dir, type, data, warn, count: 1 }];
		}
		this.changed();
	}
	clearLog() { this.log = []; this.changed(); }

	// ---------- консоль ----------

	private waiting = new Map<number, (list: string[]) => void>();
	private silent = new Map<number, number>();
	private paintTimer = 0;

	private print(dir: "log" | "cmd" | "res", level: Level, args: Value[]) {
		const last = this.log[this.log.length - 1];
		if (dir === "log" && last?.dir === "log" && last.level === level && JSON.stringify(last.args) === JSON.stringify(args)) {
			this.log = [...this.log.slice(0, -1), { ...last, count: last.count + 1 }];
		} else {
			this.log = [...this.log.slice(-499), { id: this.seq++, time: Date.now(), dir, type: "", level, args, count: 1 }];
		}
		// Приложение может писать в консоль тысячи раз в секунду
		this.paintTimer ||= window.setTimeout(() => { this.paintTimer = 0; this.changed(); }, 50);
	}

	private toApp(message: ToApp) { this.frame?.contentWindow?.postMessage({ tgConsole: message }, "*"); }

	/** Файлы расширения обновились, а Chrome всё ещё подставляет в приложение старый мост */
	get stale() { return this.rt.connected && this.rt.bridge !== process.env.BRIDGE_BUILD; }

	/** Перезагрузка закрывает вкладку эмулятора, поэтому background.ts откроет её снова */
	async reloadExtension() {
		this.flush();
		await chrome.storage.local.set({ reopen: location.href });
		chrome.runtime.reload();
	}

	/** Выполнить код внутри приложения */
	run(code: string) {
		const id = this.seq++;
		// Chrome тоже считает команду из консоли действием пользователя
		this.rt.lastTap = Date.now();
		this.print("cmd", "log", [{ t: "str", v: code }]);
		if (this.stale) return this.print("res", "error", [{ t: "err", v: tr("Расширение обновилось, но Chrome ещё не перезагрузил его. Нажмите кнопку вверху панели.") }]);
		this.silent.set(id, window.setTimeout(() => {
			this.silent.delete(id);
			this.print("res", "error", [{ t: "err", v: tr("Приложение не отвечает: страница не загрузилась или занята. Попробуйте перезапустить.") }]);
		}, 2000));
		this.toApp({ run: id, code });
	}

	/** Имена для подсказок: что есть у объекта path и начинается с prefix */
	complete(path: string, prefix: string) {
		const id = this.seq++;
		return new Promise<string[]>(done => {
			const finish = (list: string[]) => { this.waiting.delete(id); done(list); };
			this.waiting.set(id, finish);
			setTimeout(finish, 1000, []);
			this.toApp({ complete: id, path, prefix });
		});
	}

	private fromApp(m: FromApp) {
		if ("hello" in m) {
			this.set({ bridge: m.hello });
			// Приложение перезагрузило страницу само, а сеть за это время могла измениться
			void this.sendConditions();
		}
		else if ("log" in m) this.print("log", m.log, m.args);
		else if ("started" in m) { clearTimeout(this.silent.get(m.started)); this.silent.delete(m.started); }
		else if ("result" in m) this.print("res", m.ok ? "log" : "error", [m.value]);
		else if ("names" in m) this.waiting.get(m.names)?.(m.list);
		else if ("emit" in m) this.emit(m.emit, m.data);
		else if ("applied" in m) this.acks.get(m.applied)?.();
		else if ("tap" in m) this.rt.lastTap = Date.now();
		else if ("serverless" in m) this.serverless(m.serverless, m.name, m.input);
		else if ("serverlessMissing" in m) this.note("serverless", tr("Сайт не ответил на /api/{0}. Ответ можно задать на вкладке «Данные».", m.serverlessMissing), true);
		else if ("field" in m) {
			const show = !!m.show && this.settings.autoKeyboard && isMobile(this.settings.platform);
			this.set({ field: m.field, keyboard: m.field ? this.rt.keyboard || show : this.rt.field ? false : this.rt.keyboard });
		}
	}

	private serverless(id: number, name: string, input: unknown) {
		this.note("serverless_call", { name, input }, false, "out");
		const mock = this.settings.serverless.find(e => e.name === name);
		if (!mock) return this.toApp({ serverless: id });
		let answer: Record<string, unknown>;
		try {
			const value = mock.text.trim() ? JSON.parse(mock.text) : null;
			answer = mock.ok ? { ok: true, result: value } : { error_code: 400, description: "Bad Request", ...value, ok: false };
		} catch (e) {
			this.note("serverless", tr("Ответ для {0} — не JSON: {1}", name, String(e)), true);
			answer = { ok: false, error_code: 500, description: "Invalid JSON in the emulator" };
		}
		const code = Number(answer.error_code);
		this.note("serverless_result", answer, !answer.ok, "in");
		this.toApp({ serverless: id, status: answer.ok ? 200 : code >= 400 && code < 600 ? code : 400, body: JSON.stringify(answer) });
	}

	softKey(key: string) { this.toApp({ key, android: this.settings.platform === "android" }); }
	hideKeyboard() {
		// На iPhone вместе с клавиатурой пропадает и курсор, на Android он остаётся
		if (this.settings.platform === "ios") this.toApp({ blur: true });
		this.set({ keyboard: false });
	}

	toast(text: string, link?: string) {
		const id = this.seq++;
		this.toasts = [...this.toasts, { id, text, link }];
		setTimeout(() => {
			this.toasts = this.toasts.filter(t => t.id !== id);
			this.changed();
		}, 5000);
		this.changed();
	}

	ask(sheet: Omit<Sheet, "id">) { this.set({ sheets: [...this.rt.sheets, { ...sheet, id: this.seq++ }] }); }

	private drop(match: (s: Sheet) => boolean) {
		if (this.rt.sheets.some(match)) this.set({ sheets: this.rt.sheets.filter(s => !match(s)) });
	}

	answer(sheet: Sheet, button: Sheet["buttons"][number] | null, input = "") {
		if (!button) {
			this.drop(s => s.id === sheet.id);
			sheet.dismiss?.();
		} else if (button.act(input) !== true) {
			this.drop(s => s.id === sheet.id);
		}
	}

	answerError(sheet: Sheet, code: string) {
		this.drop(s => s.id === sheet.id);
		sheet.errors?.act(code);
	}

	/** Событие клиента → приложению */
	emit(eventType: string, eventData?: unknown) {
		if (!this.rt.open) return;
		// Кнопки самого Telegram тоже считаются касанием, а на Android ещё ответ в окне и считанный QR-код
		if (/^(main|secondary|settings)_button_pressed$/.test(eventType) || this.settings.platform === "android" &&
			(eventType === "qr_text_received" || eventType === "popup_closed" && "button_id" in (eventData as object ?? {}))) this.rt.lastTap = Date.now();
		this.note(eventType, eventData, false, "in");
		this.frame?.contentWindow?.postMessage(JSON.stringify({ eventType, eventData }), "*");
	}

	/** Новая страница приложения открылась во фрейме */
	appFrame = async (message: { appFrame?: true }, sender: chrome.runtime.MessageSender) => {
		if (!message?.appFrame || !sender.frameId || !sender.tab?.id) return;
		if (sender.tab.id !== (await chrome.tabs.getCurrent())?.id) return;
		await applyDefaultFont(this.settings.platform, sender.tab.id, sender.frameId).catch(() => { /* страницу уже закрыли */ });
	};

	receive = (event: MessageEvent) => {
		if (!this.rt.open || !this.frame || event.source !== this.frame.contentWindow) return;
		if (event.data?.tgConsole) return this.fromApp(event.data.tgConsole);
		if (typeof event.data !== "string") return;
		let msg: any;
		try { msg = JSON.parse(event.data); } catch { return; }
		if (typeof msg?.eventType !== "string") return;
		const { eventType, eventData } = msg;

		const host = new URL(this.url).hostname;
		if (this.settings.originGuard && new URL(event.origin).hostname !== host) {
			this.note(eventType, { [tr("заблокировано")]: tr("вызов с {0}, а приложение открыто с {1}", event.origin, host) }, true, "out");
			return;
		}
		const since = METHOD_SINCE[eventType];
		const media = /^web_app_(check|request)_media_access$/.test(eventType) && isWeb(this.settings.platform);
		const known = since || media || eventType === "iframe_ready" || eventType === "iframe_will_reload";
		const old = !!since && !versionAtLeast(this.settings.version, since);
		this.note(eventType, eventData === "" ? undefined : eventData, !known || old, "out");
		if (old) return this.note("ignored", tr("{0} появился в версии {1}, а эмулируется {2}", eventType, since, this.settings.version), true);
		if (!known) return this.note("ignored", tr("неизвестный метод {0}", eventType), true);

		if (!this.rt.connected) this.rt = { ...this.rt, connected: true };
		const p = eventData && typeof eventData === "object" ? eventData : {};
		try {
			this.handle(eventType, p);
		} catch (e) {
			this.note("handler_error", `${eventType}: ${e}`, true);
		}
	};

	// ---------- методы платформы ----------

	private get mobile() { return isMobile(this.settings.platform); }

	private get tapped() { return Date.now() - this.rt.lastTap < (this.mobile ? 10_000 : 1000); }

	private handle(type: string, p: any): void {
		const name = type.replace("web_app_", "");
		if ((NEEDS_TAP[this.settings.platform] ?? LINKS).includes(name)) {
			if (!this.tapped) {
				const text = tr("{0}: Telegram выполнит это только сразу после касания, и одного касания хватает на одну ссылку", name);
				this.note("ignored", text, true);
				return this.toast(text);
			}
			if (SPENDS_TAP.includes(name)) this.rt.lastTap = 0;
		}
		const { rt, data, settings: s } = this;
		const bot = s.botName;
		switch (type) {
			case "iframe_ready": case "iframe_will_reload": return this.changed();
			case "web_app_ready": return this.set({ ready: true });
			case "web_app_expand": return this.set({ expanded: true, dragHeight: null });
			case "web_app_close": return this.close(p.return_back ? "WebApp.close({ return_back: true })" : "WebApp.close()");
			case "web_app_request_theme": return this.sendTheme();
			case "web_app_request_viewport": this.sendViewport(true); return this.changed();
			case "web_app_request_safe_area": case "web_app_request_content_safe_area": return this.sendInsets(true);

			case "web_app_set_header_color": return this.set({ header: p.color || p.color_key || "bg_color" });
			case "web_app_set_background_color": return this.set({ background: p.color || "" });
			case "web_app_set_bottom_bar_color": return this.set({ bottomBar: p.color || "" });
			case "web_app_setup_back_button": return this.set({ backButton: !!p.is_visible });
			case "web_app_setup_settings_button": return this.set({ settingsButton: !!p.is_visible });
			case "web_app_setup_main_button": return this.set({ main: { ...rt.main, ...p } });
			case "web_app_setup_secondary_button": return this.set({ secondary: { ...rt.secondary, ...p } });
			case "web_app_setup_closing_behavior": return this.set({ closingConfirmation: !!p.need_confirmation });
			case "web_app_setup_swipe_behavior": return this.set({ verticalSwipes: !!p.allow_vertical_swipe });
			case "web_app_toggle_orientation_lock": {
				this.set({ orientationLocked: !!p.locked });
				return this.setSettings({});
			}
			case "web_app_hide_keyboard": return this.set({ keyboard: false });

			case "web_app_request_fullscreen":
				if (rt.fullscreen) return this.emit("fullscreen_failed", { error: "ALREADY_FULLSCREEN" });
				this.set({ fullscreen: true, expanded: true });
				return this.emit("fullscreen_changed", { is_fullscreen: true });
			case "web_app_exit_fullscreen": return this.exitFullscreen();

			case "web_app_trigger_haptic_feedback": {
				const kind = p.type === "impact" ? `impact: ${p.impact_style}` : p.type === "notification" ? `notification: ${p.notification_type}` : "selection";
				return this.set({ haptic: { n: rt.haptic.n + 1, kind } });
			}

			case "web_app_data_send":
				if (s.launchMode !== "keyboard" && !s.manualInitData) return this.note("ignored", tr("sendData работает только при запуске с кнопки клавиатуры (вкладка «Запуск»)"), true);
				this.close("WebApp.sendData()");
				this.toBot(userMessage(s, { web_app_data: { button_text: tr("Открыть"), data: p.data } }))
					.then(sent => this.toast(sent ? tr("Бот получил web_app_data: {0}", p.data) : tr("web_app_data (боту не доставлено): {0}", p.data)));
				return;
			case "web_app_switch_inline_query":
				this.close("WebApp.switchInlineQuery()");
				return this.toast(`${p.chat_types?.length ? tr("Выбор чата ({0}) → ", p.chat_types.join(", ")) : ""}@${s.botUsername} ${p.query ?? ""}`);
			case "web_app_open_link":
				if (!/^https?:/i.test(p.url)) return this.note("ignored", tr("openLink: недопустимый адрес {0}", p.url), true);
				chrome.tabs.create({ url: p.url });
				return;
			case "web_app_open_tg_link": {
				const link = "https://t.me" + (String(p.path_full).startsWith("/") ? "" : "/") + p.path_full;
				if (!versionAtLeast(s.version, "7.0")) this.close(tr("openTelegramLink до версии 7.0 закрывает приложение"));
				return this.toast(tr("Telegram открыл бы {0}", link), link);
			}

			case "web_app_open_popup": {
				const labels: Record<string, string> = { ok: "OK", close: tr("Закрыть"), cancel: tr("Отмена") };
				const buttons = Array.isArray(p.buttons) && p.buttons.length ? p.buttons : [{ type: "close", id: "" }];
				return this.ask({
					popup: true, title: p.title, text: p.message,
					dismiss: () => this.emit("popup_closed", {}),
					buttons: buttons.map((b: any) => ({
						text: labels[b.type] ?? b.text ?? "", kind: b.type === "destructive" ? "danger" as const : undefined,
						act: () => this.emit("popup_closed", { button_id: b.id ?? "" }),
					})),
				});
			}

			case "web_app_open_scan_qr_popup": {
				const closed = () => { if (versionAtLeast(s.version, "7.7")) this.emit("scan_qr_popup_closed"); };
				return this.ask({
					tag: "qr", title: tr("Сканер QR"), text: p.text, input: { label: tr("Содержимое QR-кода"), value: "" }, dismiss: closed,
					buttons: [
						// Как в клиенте: сканер открыт, пока его не закроет приложение или пользователь
						{ text: tr("Считать код"), kind: "primary", act: data => { this.emit("qr_text_received", { data }); return true; } },
						{ text: tr("Закрыть"), act: closed },
					],
				});
			}
			// scan_qr_popup_closed приходит, только если сканер закрыл сам пользователь
			case "web_app_close_scan_qr_popup": return this.drop(x => x.tag === "qr");

			case "web_app_read_text_from_clipboard": {
				if (s.launchMode !== "attachment" && !s.manualInitData) {
					this.note("no_access", tr("буфер обмена доступен только при запуске из меню вложений (вкладка «Запуск»)"), true);
					return this.emit("clipboard_text_received", { req_id: p.req_id, data: null });
				}
				if (!this.tapped) {
					this.note("ignored", tr("буфер обмена доступен только сразу после касания"), true);
					return this.emit("clipboard_text_received", { req_id: p.req_id });
				}
				window.focus();
				navigator.clipboard.readText()
					.then(text => this.emit("clipboard_text_received", { req_id: p.req_id, data: text }))
					.catch(e => {
						this.note("clipboard_error", String(e), true);
						this.emit("clipboard_text_received", { req_id: p.req_id, data: null });
					});
				return;
			}

			case "web_app_open_invoice": {
				const done = (status: string) => () => this.emit("invoice_closed", { slug: p.slug, status });
				return this.withRecord("invoice", p.slug, invoice => this.ask({
					title: invoice?.title ?? tr("Оплата счёта"), dismiss: done("cancelled"),
					text: invoice ? tr("{0}\n{1}\nДеньги не списываются.", invoice.description, invoice.currency === "XTR" ? `${totalAmount(invoice)} ⭐` : tr("{0} (мин. единиц {1})", totalAmount(invoice), invoice.currency))
						: tr("Инвойс {0}. Чем закончится платёж?", p.slug),
					buttons: [
						{ text: tr("Оплачен (paid)"), kind: "primary", act: invoice ? () => { this.pay(p.slug, invoice); } : done("paid") },
						{ text: tr("В обработке (pending)"), act: done("pending") },
						{ text: tr("Ошибка (failed)"), kind: "danger", act: done("failed") },
						{ text: tr("Отменён (cancelled)"), act: done("cancelled") },
					],
				}));
			}

			case "web_app_request_write_access": {
				const reply = (status: string) => this.emit("write_access_requested", { status });
				if (data.writeAccess) return reply("allowed");
				return this.confirm(tr("Разрешить писать вам?"), tr("{0} сможет отправлять вам сообщения.", bot), tr("Разрешить"),
					() => {
						this.setData({ writeAccess: true });
						this.toBot(userMessage(s, { write_access_allowed: { from_request: true } }));
						reply("allowed");
					}, () => reply("cancelled"));
			}
			case "web_app_request_phone":
				return this.confirm(tr("Поделиться номером?"), tr("{0} получит ваш номер +{1}.", bot, s.phone), tr("Поделиться"),
					() => {
						this.setData({ contactShared: true });
						const { id: user_id, first_name, last_name } = s.user;
						this.toBot(userMessage(s, { contact: { phone_number: s.phone, first_name, last_name, user_id } }));
						this.emit("phone_requested", { status: "sent" });
					},
					() => this.emit("phone_requested", { status: "cancelled" }));
			case "web_app_request_chat":
				return this.withRecord("button", p.req_id, button => this.confirm(tr("Поделиться чатом?"),
					tr("{0}. Будет отправлен «{1}».", button?.text ?? tr("{0} просит выбрать чат (запрос {1})", bot, p.req_id), s.chat.title), tr("Отправить"),
					() => {
						const request_id = button?.request_chat?.request_id;
						if (request_id !== undefined) this.toBot(userMessage(s, { chat_shared: { request_id, chat_id: s.chat.id } }));
						this.emit("requested_chat_sent", { req_id: p.req_id });
					},
					() => this.emit("requested_chat_failed", { req_id: p.req_id, error: "USER_DECLINED" })));

			case "web_app_request_emoji_status_access": {
				const reply = (status: string) => this.emit("emoji_status_access_requested", { status });
				if (data.emojiAccess) return reply("allowed");
				return this.confirm(tr("Доступ к эмодзи-статусу"), tr("{0} сможет менять ваш эмодзи-статус.", bot), tr("Разрешить"),
					() => { this.setData({ emojiAccess: true }); reply("allowed"); }, () => reply("cancelled"));
			}
			case "web_app_set_emoji_status":
				if (!/^\d+$/.test(String(p.custom_emoji_id))) return this.emit("emoji_status_failed", { error: "SUGGESTED_EMOJI_INVALID" });
				if (p.duration !== undefined && !(Number.isInteger(p.duration) && p.duration >= 0)) return this.emit("emoji_status_failed", { error: "DURATION_INVALID" });
				return this.confirm(tr("Установить эмодзи-статус?"), tr("Эмодзи {0}{1}.", p.custom_emoji_id, p.duration ? tr(" на {0} с", p.duration) : ""), tr("Установить"),
					() => this.emit("emoji_status_set"), () => this.emit("emoji_status_failed", { error: "USER_DECLINED" }), undefined,
					{ codes: ["SERVER_ERROR", "SUGGESTED_EMOJI_INVALID", "DURATION_INVALID", "UNSUPPORTED", "UNKNOWN_ERROR"], act: error => this.emit("emoji_status_failed", { error }) });

			case "web_app_send_prepared_message":
				return this.withRecord("message", p.id, m => this.confirm(tr("Отправить сообщение?"),
					m ? [m.title, m.input_message_content?.message_text ?? m.caption].filter(Boolean).join("\n") || m.type : tr("Подготовленное сообщение {0}.", p.id), tr("Отправить"),
					() => this.emit("prepared_message_sent"), () => this.emit("prepared_message_failed", { error: "USER_DECLINED" }), undefined,
					{ codes: ["MESSAGE_EXPIRED", "MESSAGE_SEND_FAILED", "UNSUPPORTED", "UNKNOWN_ERROR"], act: error => this.emit("prepared_message_failed", { error }) }));
			case "web_app_share_to_story":
				if (!s.user.is_premium && p.text?.length > 200) this.note("limit", tr("подпись истории длиннее 200 символов доступна только с Premium"), true);
				if (!s.user.is_premium && p.widget_link) this.note("limit", tr("ссылку в истории может опубликовать только пользователь с Premium"), true);
				return this.ask({
					title: tr("Новая история"), image: p.media_url,
					text: [p.text, p.widget_link && tr("Ссылка: {0} {1}", p.widget_link.name ?? "", p.widget_link.url)].filter(Boolean).join("\n"),
					buttons: [{ text: tr("Опубликовать"), kind: "primary", act: () => this.toast(tr("История опубликована (эмуляция)")) }, { text: tr("Отмена"), act: () => { } }],
				});
			case "web_app_request_file_download":
				return this.confirm(tr("Скачать файл?"), `${p.file_name}\n${p.url}`, tr("Скачать"), () => {
					this.emit("file_download_requested", { status: "downloading" });
					// Telegram требует, чтобы сервер отдавал файл с Content-Disposition: attachment, тогда браузер его скачает
					chrome.tabs.create({ url: p.url });
				}, () => this.emit("file_download_requested", { status: "cancelled" }));

			case "web_app_check_home_screen":
				return this.emit("home_screen_checked", { status: !this.mobile ? "unsupported" : s.homeScreenUnknown ? "unknown" : data.onHomeScreen ? "added" : "missed" });
			case "web_app_add_to_home_screen":
				if (!this.mobile) return this.emit("home_screen_failed", { error: "UNSUPPORTED" });
				return this.addToHomeScreen();

			case "web_app_invoke_custom_method": return void this.customMethod(p);
			case "web_app_biometry_get_info": return this.sendBiometry();
			case "web_app_biometry_request_access": {
				if (!this.biometry || data.biometryAccess !== null) return this.sendBiometry();
				const reply = (biometryAccess: boolean) => () => { this.setData({ biometryAccess }); this.sendBiometry(); };
				return this.confirm(tr("Доступ к биометрии"), p.reason || tr("{0} сможет использовать биометрию.", bot), tr("Разрешить"), reply(true), reply(false));
			}
			case "web_app_biometry_request_auth": {
				const fail = () => this.emit("biometry_auth_requested", { status: "failed" });
				if (!this.biometry || !data.biometryAccess) return fail();
				return this.confirm(s.biometry === "face" ? "Face ID" : tr("Отпечаток пальца"), p.reason || tr("Подтвердите личность"), tr("Распознано"),
					() => this.emit("biometry_auth_requested", { status: "authorized", token: this.data.biometryToken }), fail, tr("Не распознано"));
			}
			case "web_app_biometry_update_token": {
				if (!this.biometry || !data.biometryAccess) return this.emit("biometry_token_updated", { status: "failed" });
				this.setData({ biometryToken: String(p.token ?? "") });
				return this.emit("biometry_token_updated", { status: p.token ? "updated" : "removed" });
			}
			case "web_app_biometry_open_settings":
				return this.permission(tr("Биометрия"), v => { this.setData({ biometryAccess: v }); this.sendBiometry(); });

			// Не описано в документации: так telegram-web-app.js в Telegram Web управляет getUserMedia
			case "web_app_check_media_access": return this.sendMediaAccess("checked");
			case "web_app_request_media_access": {
				const kinds = (["camera", "microphone"] as const).filter(k => p[k] && data[k] === "not_requested");
				if (!kinds.length) return this.sendMediaAccess("requested");
				const reply = (access: MediaAccess) => () => {
					this.setData(Object.fromEntries(kinds.map(k => [k, access])));
					if (access === "granted") this.set({ mediaReload: true });
					this.sendMediaAccess("requested");
				};
				const names = kinds.map(k => k === "camera" ? tr("камере") : tr("микрофону")).join(tr(" и "));
				return this.confirm(tr("Доступ к {0}", names), tr("{0} просит доступ к {1}. Он заработает после перезагрузки приложения.", bot, names), tr("Разрешить"), reply("granted"), reply("denied"));
			}

			case "web_app_check_location": return this.sendLocationInfo();
			case "web_app_request_location": {
				const no = () => this.emit("location_requested", { available: false });
				if (!this.locationAvailable || data.locationAccess === false) return no();
				if (data.locationAccess) return this.sendLocation();
				return this.confirm(tr("Доступ к геопозиции"), tr("{0} сможет узнавать, где вы находитесь.", bot), tr("Разрешить"),
					() => { this.setData({ locationAccess: true }); this.sendLocation(); },
					() => { this.setData({ locationAccess: false }); no(); });
			}
			case "web_app_open_location_settings":
				return this.permission(tr("Геопозиция"), v => { this.setData({ locationAccess: v }); this.sendLocationInfo(); });
		}

		const storage = /^web_app_(device|secure)_storage_(save_key|get_key|restore_key|clear)$/.exec(type);
		if (storage) return this.storage(storage[1] as "device" | "secure", storage[2], p);
		const sensor = /^web_app_(start|stop)_(accelerometer|gyroscope|device_orientation)$/.exec(type);
		if (sensor) {
			const name = sensor[2] as SensorName;
			if (sensor[1] === "start") return this.startSensor(name, p);
			this.stopSensor(name);
			return this.emit(`${name}_stopped`);
		}
	}

	private confirm(title: string, text: string, yes: string, onYes: () => void, onNo: () => void, no = tr("Отклонить"), errors?: Sheet["errors"]) {
		this.ask({ title, text, errors, dismiss: onNo, buttons: [{ text: yes, kind: "primary", act: onYes }, { text: no, act: onNo }] });
	}

	private permission(name: string, apply: (v: boolean) => void) {
		this.ask({
			title: tr("Настройки бота: {0}", name), text: tr("Разрешить приложению доступ?"),
			buttons: [{ text: tr("Включить"), kind: "primary", act: () => apply(true) }, { text: tr("Выключить"), act: () => apply(false) }],
		});
	}

	exitFullscreen() {
		if (!this.rt.fullscreen) return;
		this.set({ fullscreen: false });
		this.emit("fullscreen_changed", { is_fullscreen: false });
	}

	addToHomeScreen() {
		this.confirm(tr("Добавить на главный экран?"), this.settings.botName, tr("Добавить"),
			() => {
				this.setData({ onHomeScreen: true });
				if (!this.settings.homeScreenUnknown) this.emit("home_screen_added");
			},
			() => this.emit("home_screen_failed", { error: "USER_DECLINED" }));
	}

	private async customMethod({ req_id, method, params = {} }: any) {
		const launch = this.rt.launch;
		const reply = (body: { result?: unknown; error?: string }) => {
			if (this.rt.launch === launch) this.emit("custom_method_invoked", { req_id, ...body });
		};
		const { cloud } = this.data;
		const keys: string[] = ([] as string[]).concat(params.keys ?? []);
		const okKey = (k: unknown) => typeof k === "string" && /^[\w-]{1,128}$/.test(k);
		switch (method) {
			case "getStorageKeys": return reply({ result: Object.keys(cloud) });
			case "getStorageValues":
				if (!keys.every(okKey)) return reply({ error: "KEY_INVALID" });
				return reply({ result: Object.fromEntries(keys.map(k => [k, cloud[k] ?? ""])) });
			case "deleteStorageValues":
				if (!keys.every(okKey)) return reply({ error: "KEY_INVALID" });
				this.setData({ cloud: Object.fromEntries(Object.entries(cloud).filter(([k]) => !keys.includes(k))) });
				return reply({ result: true });
			case "saveStorageValue":
				if (!okKey(params.key)) return reply({ error: "KEY_INVALID" });
				if (typeof params.value !== "string" || params.value.length > 4096) return reply({ error: "VALUE_INVALID" });
				if (!(params.key in cloud) && Object.keys(cloud).length >= 1024) return reply({ error: "QUOTA_EXCEEDED" });
				this.setData({ cloud: { ...cloud, [params.key]: params.value } });
				return reply({ result: true });
			case "getCurrentTime": return reply({ result: Math.floor(Date.now() / 1000) });
			case "getRequestedContact": return reply({ result: this.data.contactShared ? await buildContact(this.settings) : "" });
			default: return reply({ error: "METHOD_INVALID" });
		}
	}

	private storage(kind: "device" | "secure", op: string, { req_id, key, value }: any) {
		const reply = (event: string, body = {}) => this.emit(`${kind}_storage_${event}`, { req_id, ...body });
		const fail = (error: string) => reply("failed", { error });
		if (kind === "secure" && !this.mobile) return fail("UNSUPPORTED");
		const items = this.data[kind];
		if (op === "clear") {
			this.setData({ [kind]: {} });
			return reply("cleared");
		}
		if (typeof key !== "string" || !key) return fail("KEY_INVALID");
		if (op === "get_key") {
			const found = items[key] ?? null;
			return reply("key_received", { value: found, ...(kind === "secure" && found === null && { can_restore: key in this.data.secureBackup }) });
		}
		if (op === "restore_key") {
			const backup = this.data.secureBackup;
			if (!(key in backup)) return fail("RESTORE_UNAVAILABLE");
			return this.confirm(tr("Восстановить данные?"), tr("Ключ «{0}» сохранён на прошлом устройстве.", key), tr("Восстановить"), () => {
				this.setData({ secure: { ...this.data.secure, [key]: backup[key] } });
				reply("key_restored", { value: backup[key] });
			}, () => fail("RESTORE_CANCELLED"));
		}
		const next = { ...items };
		if (value === null || value === undefined) delete next[key];
		else if (typeof value !== "string") return fail("VALUE_INVALID");
		else next[key] = value;
		if (kind === "secure" ? Object.keys(next).length > 10 : JSON.stringify(next).length > 5 * 1024 * 1024) return fail("QUOTA_EXCEEDED");
		this.setData({ [kind]: next });
		reply("key_saved");
	}

	/** «Сменить телефон»: локальные данные пропадают, секреты остаются в резервной копии */
	changePhone() {
		this.setData({ secureBackup: { ...this.data.secureBackup, ...this.data.secure }, secure: {}, device: {}, onHomeScreen: false, biometryAccess: null, biometryToken: "" });
	}

	private get biometry() { return this.mobile && !!this.settings.biometry; }
	private sendBiometry() {
		const { biometryAccess: a, biometryToken } = this.data;
		this.emit("biometry_info_received", !this.biometry ? { available: false } : {
			available: true, type: this.settings.biometry, access_requested: a !== null, access_granted: !!a,
			token_saved: !!biometryToken, device_id: `emulator-${this.settings.device}`,
		});
	}

	private sendMediaAccess(event: "checked" | "requested") {
		const { camera, microphone } = this.data;
		this.emit(`media_access_${event}`, { supported: true, camera, microphone, reload_required: this.rt.mediaReload });
	}

	private get locationAvailable() { return this.mobile && this.settings.location.available; }
	private sendLocationInfo() {
		const a = this.data.locationAccess;
		this.emit("location_checked", this.locationAvailable ? { available: true, access_requested: a !== null, access_granted: !!a } : { available: false });
	}
	private sendLocation() {
		const { latitude, longitude, altitude, speed, course, accuracy } = this.settings.location;
		this.emit("location_requested", {
			available: true, latitude, longitude, altitude, speed, course,
			horizontal_accuracy: accuracy, vertical_accuracy: accuracy, speed_accuracy: 1, course_accuracy: 5,
		});
	}

	// ---------- сенсоры ----------

	setOrientation(patch: Partial<Host["orientation"]>) { this.orientation = { ...this.orientation, ...patch }; this.changed(); }
	shake() { this.shakeUntil = Date.now() + 1000; }

	private startSensor(name: SensorName, p: any) {
		if (!this.mobile || !this.settings.sensors) return this.emit(`${name}_failed`, { error: "UNSUPPORTED" });
		this.stopSensor(name);
		if (name === "gyroscope") this.lastOrientation = { ...this.orientation, t: Date.now() };
		const rate = Math.min(1000, Math.max(20, Number(p.refresh_rate) || 1000));
		const tick = () => { if (!this.rt.asleep) this.emit(`${name}_changed`, this.readSensor(name, !!p.need_absolute)); };
		this.sensorTimers.set(name, window.setInterval(tick, rate));
		this.emit(`${name}_started`);
		tick();
	}

	private stopSensor(name: SensorName) {
		clearInterval(this.sensorTimers.get(name));
		this.sensorTimers.delete(name);
	}

	private readSensor(name: SensorName, absolute: boolean) {
		const { alpha, beta, gamma } = this.orientation;
		if (name === "device_orientation") return { absolute, alpha: alpha * RAD, beta: beta * RAD, gamma: gamma * RAD };
		const noise = Date.now() < this.shakeUntil ? 25 : 0;
		const jitter = (v: number) => v + (Math.random() - 0.5) * 2 * noise;
		if (name === "accelerometer") {
			const b = beta * RAD, g = gamma * RAD;
			return { x: jitter(-G * Math.cos(b) * Math.sin(g)), y: jitter(G * Math.sin(b)), z: jitter(G * Math.cos(b) * Math.cos(g)) };
		}
		const last = this.lastOrientation, t = Date.now(), dt = Math.max(0.001, (t - last.t) / 1000);
		this.lastOrientation = { alpha, beta, gamma, t };
		const speed = (v: number, prev: number) => jitter((v - prev) * RAD / dt);
		return { x: speed(beta, last.beta), y: speed(gamma, last.gamma), z: speed(alpha, last.alpha) };
	}
}

export const host = new Host();
systemDark.addEventListener("change", () => { if (host.settings.autoScheme) host.setTheme("system"); });
