import { type Network, phoneConditions } from "./conditions";
import type { Field, FromApp, Level, ToApp, Value } from "./console";
import { type PhoneFont, phoneFonts } from "./fonts";
import { phoneScrollbars } from "./scrollbars";

// Выполняется в MAIN world до скриптов страницы. Активен только во фрейме, который открыл эмулятор:
// настройки приходят через window.name, потому что нужны синхронно.
(() => {
	const PREFIX = "tg-emulator:";
	if (window.parent === window || window.parent !== window.top || !window.name.startsWith(PREFIX)) return;
	const host = location.ancestorOrigins[0];
	if (!host?.startsWith("chrome-extension://")) return;

	let config: { launch: string; proxy: boolean; ua?: string; phone?: "ios" | "android"; font?: PhoneFont; lang?: string; ru?: boolean; network?: Network };
	try {
		config = JSON.parse(window.name.slice(PREFIX.length));
	} catch {
		return;
	}

	// SDK хранят параметры запуска в sessionStorage, и там они важнее хеша. Новый запуск = чистое хранилище,
	// а перезагрузка внутри того же запуска ничего не теряет.
	try {
		if (sessionStorage.getItem("__tg_emulator_launch") !== config.launch) {
			for (const key of Object.keys(sessionStorage)) {
				if (/^(__telegram__|tapps\/|tma\.js\/|telegram-apps\/)/.test(key)) sessionStorage.removeItem(key);
			}
			sessionStorage.setItem("__tg_emulator_launch", config.launch);
		}
	} catch { }

	const define = (key: string, value: unknown) =>
		Object.defineProperty(Navigator.prototype, key, { get: () => value, configurable: true });
	if (config.lang) {
		const lang = config.lang;
		define("language", lang);
		define("languages", Object.freeze([lang, lang.split("-")[0]]));
		// Даты и числа без явного языка тоже форматируются на языке системы
		for (const name of ["Collator", "DateTimeFormat", "ListFormat", "NumberFormat", "PluralRules", "RelativeTimeFormat", "Segmenter"]) {
			const original = (Intl as any)[name];
			if (original) (Intl as any)[name] = new Proxy(original, {
				construct: (target, [locale, ...rest], self) => Reflect.construct(target, [locale ?? lang, ...rest], self),
				apply: (target, self, [locale, ...rest]) => Reflect.apply(target, self, [locale ?? lang, ...rest]),
			});
		}
		const localize = (proto: any, method: string, at = 0) => {
			const original = proto[method];
			Object.defineProperty(proto, method, {
				configurable: true, writable: true,
				value(...args: unknown[]) { while (args.length < at) args.push(undefined); args[at] ??= lang; return original.apply(this, args); },
			});
		};
		for (const method of ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"]) localize(Date.prototype, method);
		localize(Number.prototype, "toLocaleString");
		localize(BigInt.prototype, "toLocaleString");
		localize(String.prototype, "localeCompare", 1);
	}

	if (config.ua) {
		define("userAgent", config.ua);
		define("appVersion", config.ua.replace(/^Mozilla\//, ""));
		define("userAgentData", undefined);
	}

	const conditions = phoneConditions(config.network ?? "online", config.phone === "ios");
	if (config.phone) phoneScrollbars(config.phone);
	if (config.font) phoneFonts(config.font);

	// SDK по-разному проверяют, что они во фрейме, и часть из них шлёт сообщения строго на web.telegram.org:
	// браузер такие сообщения эмулятору не доставит. Поэтому и отправку, и приём ведём сами.
	const TELEGRAM_WEB = "https://web.telegram.org";
	const win = window as any;
	const emulator = window.parent;
	const send = (message: unknown) => emulator.postMessage(message, host);
	const replaceParent = (value: unknown) =>
		Object.defineProperty(window, "parent", { get: () => value, configurable: true });
	let deliver: (raw: string) => void;

	if (config.proxy) {
		// Нативный клиент: страница открыта в верхнем окне, методы идут через TelegramWebviewProxy,
		// события клиент передаёт прямым вызовом receiveEvent.
		win.TelegramWebviewProxy = {
			postEvent(eventType: string, eventData?: string) {
				let data: unknown = eventData;
				try { data = JSON.parse(eventData as string); } catch { }
				send(JSON.stringify({ eventType, eventData: data }));
			},
		};
		replaceParent(window);
		const post = window.postMessage;
		win.postMessage = function (message: unknown, target?: unknown, ...rest: unknown[]) {
			if (target === TELEGRAM_WEB) return send(message);
			return (post as Function).call(window, message, target, ...rest);
		};
		deliver = raw => {
			const { eventType, eventData } = JSON.parse(raw);
			const receiver = [win.Telegram?.WebView, win.TelegramGameProxy].find(o => typeof o?.receiveEvent === "function");
			if (receiver) receiver.receiveEvent(eventType, eventData);
			else win.TelegramGameProxy_receiveEvent?.(eventType, eventData);
		};
	} else {
		// Telegram Web: настоящий обмен через postMessage, только родитель представляется web.telegram.org
		const parent = { postMessage: (message: unknown) => send(message) };
		replaceParent(parent);
		deliver = raw => {
			const event = new MessageEvent("message", { data: raw, origin: TELEGRAM_WEB });
			Object.defineProperty(event, "source", { value: parent });
			window.dispatchEvent(event);
		};
	}


	// ---------- консоль эмулятора ----------

	const tr = (ru: string, en: string) => config.ru ? ru : en;
	const tell = (message: FromApp) => { try { send({ tgConsole: message }); } catch { } };
	tell({ hello: process.env.BRIDGE_BUILD });

	// Часть методов Telegram выполняет только вскоре после касания
	for (const type of config.proxy ? ["pointerdown"] : ["pointerdown", "keydown"])
		window.addEventListener(type, event => { if (event.isTrusted) tell({ tap: true }); }, true);

	// ---------- Serverless ----------

	const calls = new Map<number, (answer: { status?: number; body?: string }) => void>();
	let callId = 0;
	const realFetch = window.fetch;
	window.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
		const [url, init] = args, pass = () => Reflect.apply(realFetch, this, args) as Promise<Response>;
		// Именно так запрос собирает telegram-web-app.js; у самих приложений бывает похожий заголовок «tma …»
		const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
		if (typeof url !== "string" || !url.startsWith("/api/") || init?.credentials !== "omit" || typeof auth !== "string" || !auth.startsWith("TMA ") || !navigator.onLine) return pass();
		const name = url.slice(5), id = ++callId;
		let input: unknown;
		try { input = JSON.parse(String(init.body)); } catch { }
		return new Promise<{ status?: number; body?: string }>(done => {
			calls.set(id, done);
			setTimeout(done, 1000, {});
			tell({ serverless: id, name, input });
		}).then(({ status, body }) => {
			calls.delete(id);
			if (body !== undefined) return new Response(body, { status, headers: { "content-type": "application/json" } });
			return pass().then(response => {
				if ([404, 405, 501].includes(response.status)) tell({ serverlessMissing: name });
				return response;
			}, error => { tell({ serverlessMissing: name }); throw error; });
		});
	};

	/** getters: вызывать ли геттеры. В чужих логах нельзя: это может изменить поведение приложения */
	const snapshot = (input: unknown, getters: boolean): Value => {
		let budget = 800;
		const visit = (value: any, depth: number): Value => {
			budget--;
			if (typeof value === "string") return { t: "str", v: value.slice(0, 10000), cut: value.length > 10000 };
			if (typeof value === "function") return { t: "fn", v: `ƒ ${value.name || "anonymous"}()` };
			if (value === null || typeof value !== "object") return { t: "prim", v: Object.is(value, -0) ? "-0" : typeof value === "bigint" ? `${value}n` : String(value) };
			const tag = Object.prototype.toString.call(value).slice(8, -1);
			if (value instanceof Error || tag === "Error" || tag === "DOMException") {
				const title = `${value.name}: ${value.message}`, stack = String(value.stack ?? "");
				return { t: "err", v: stack.includes(value.message) && stack ? stack : `${title}\n${stack}`.trim() };
			}
			if (value instanceof Element) return { t: "el", v: value.outerHTML.slice(0, 500), cut: value.outerHTML.length > 500 };
			if (value instanceof Date || value instanceof RegExp) return { t: "prim", v: String(value) };
			const array = Array.isArray(value) || ArrayBuffer.isView(value) && "length" in value;
			const node: Value = { t: array ? "arr" : "obj", v: array ? String((value as any).length) : value.constructor?.name || tag };
			if (depth >= 4 || budget <= 0) return { ...node, cut: true };
			node.k = [];
			const add = (key: string, get: () => unknown) => {
				if (node.k!.length >= 100 || budget <= 0) { node.cut = true; return false; }
				let child: Value;
				try { child = visit(get(), depth + 1); } catch (e) { child = { t: "prim", v: `[${tr("ошибка", "error")}: ${e}]` }; }
				node.k!.push([key, child]);
				return true;
			};
			if (value instanceof Map) { for (const [k, v] of value) if (!add(typeof k === "object" ? "{…}" : String(k), () => v)) break; }
			else if (value instanceof Set) { let i = 0; for (const v of value) if (!add(String(i++), () => v)) break; }
			else for (const key of Object.keys(value)) {
				const d = Object.getOwnPropertyDescriptor(value, key);
				if (!add(key, () => d?.get && !getters ? tr("(геттер)", "(getter)") : value[key])) break;
			}
			return node;
		};
		try { return visit(input, 0); } catch { return { t: "prim", v: tr("[значение нельзя показать]", "[cannot display value]") }; }
	};

	/** Подстановки console.log: %s, %d, %o; стили %c отбрасываем */
	const format = (args: unknown[]): unknown[] => {
		if (typeof args[0] !== "string" || !args[0].includes("%")) return args;
		const rest = args.slice(1);
		const text = args[0].replace(/%([sdifoOc%])/g, (all, kind) => {
			if (kind === "%") return "%";
			if (!rest.length) return all;
			if (kind === "c") { rest.shift(); return ""; }
			if (/[oO]/.test(kind) || typeof rest[0] === "object") return all;
			const value = rest.shift();
			return kind === "d" || kind === "i" ? String(Math.trunc(Number(value))) : kind === "f" ? String(Number(value)) : String(value);
		});
		return [text, ...rest];
	};

	let busy = false;
	const report = (level: Level, args: unknown[]) => {
		// Геттер или toString внутри объекта сам может писать в консоль
		if (busy) return;
		busy = true;
		try { tell({ log: level, args: format(args).slice(0, 20).map(a => snapshot(a, false)) }); } catch { } finally { busy = false; }
	};
	const methods: Record<string, Level> = { log: "log", info: "info", warn: "warn", error: "error", debug: "debug", dir: "log", table: "log", trace: "log" };
	for (const [name, level] of Object.entries(methods)) {
		const original = win.console[name] as Function;
		win.console[name] = function (...args: unknown[]) {
			// Официальный SDK дублирует в консоль каждое событие, а они и так есть в журнале
			if (!(typeof args[0] === "string" && /^\[Telegram\.WebView\] [<>]/.test(args[0]))) report(level, args);
			return original.apply(this, args);
		};
	}
	const assert = win.console.assert as Function;
	win.console.assert = function (ok: unknown, ...args: unknown[]) {
		if (!ok) report("error", ["Assertion failed:", ...args]);
		return assert.call(this, ok, ...args);
	};
	window.addEventListener("error", event => {
		const el = event.target as any;
		if (el && el !== window) return report("error", [`${tr("Не загрузилось", "Failed to load")}: ${el.src || el.href || el.tagName}`]);
		report("error", event.error ? [event.error] : [`${event.message} (${event.filename}:${event.lineno})`]);
	}, true);
	window.addEventListener("unhandledrejection", event => report("error", [tr("Необработанный отказ Promise:", "Unhandled promise rejection:"), event.reason]));

	const globalEval = eval;
	/** Как в консоли Chrome: {a: 1} это объект, await работает, переменные видны следующим командам */
	const evaluate = (code: string): unknown => {
		if (/\bawait\b/.test(code)) {
			const body = code.replace(/^(?:const|let|var)\s+(?=[\w$]+\s*=)/gm, "");
			try {
				return globalEval(`(async () => (${body.replace(/;\s*$/, "")}\n))()`);
			} catch (e) {
				if (!(e instanceof SyntaxError)) throw e;
				return globalEval(`(async () => {${body}\n})()`);
			}
		}
		if (/^\s*\{/.test(code)) {
			try { return globalEval(`(${code}\n)`); } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
		}
		return globalEval(code.replace(/^(?:const|let)\s/gm, "var "));
	};
	const run = async (id: number, code: string) => {
		tell({ started: id });
		const before = Object.getOwnPropertyDescriptor(window, "$emit");
		try {
			Object.defineProperty(window, "$emit", { configurable: true, writable: true, value: (type: string, data?: unknown) => tell({ emit: String(type), data }) });
			let value: unknown;
			try {
				value = evaluate(code);
			} finally {
				if (before) Object.defineProperty(window, "$emit", before); else delete win.$emit;
			}
			if (/\bawait\b/.test(code)) value = await value;
			tell({ result: id, ok: true, value: snapshot(value, true) });
		} catch (e) {
			const blocked = e instanceof EvalError || /unsafe-eval|Trusted ?Type/i.test(String(e));
			tell({ result: id, ok: false, value: blocked
				? { t: "err", v: tr("Сайт запрещает выполнять код из консоли (CSP без unsafe-eval). События и логи видны, а команды вводите в DevTools (F12), выбрав фрейм Mini App.",
					"This site forbids running code from the console (CSP without unsafe-eval). Events and logs still work; to run commands, open DevTools (F12) and select the Mini App frame.") }
				: snapshot(e, false) });
		}
	};
	const complete = (id: number, path: string, prefix: string) => {
		const names = new Set<string>();
		try {
			const [root, ...keys] = path.split(".").filter(Boolean);
			let target: any = window;
			if (root) {
				// Через eval видны и глобальные const/let, которых нет в window
				try { target = /^[\w$]+$/.test(root) ? globalEval(root) : undefined; } catch { target = win[root]; }
			}
			for (const key of keys) target = target[key];
			for (let o = target === null || target === undefined ? null : Object(target); o; o = Object.getPrototypeOf(o)) {
				if (o === Object.prototype && names.size) break;
				for (const name of Object.getOwnPropertyNames(o)) if (/^[A-Za-z_$][\w$]*$/.test(name) && name.toLowerCase().startsWith(prefix.toLowerCase())) names.add(name);
			}
		} catch { }
		tell({ names: id, list: [...names].sort((a, b) => Number(b.startsWith(prefix)) - Number(a.startsWith(prefix)) || a.localeCompare(b)).slice(0, 50) });
	};

	// ---------- экранная клавиатура ----------

	const editable = (el: Element | null): HTMLElement | null => {
		while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
		if (el instanceof HTMLTextAreaElement) return el.readOnly || el.disabled ? null : el;
		if (el instanceof HTMLInputElement) return el.readOnly || el.disabled || !/^(text|search|email|url|tel|number|password)$/.test(el.type) ? null : el;
		return el instanceof HTMLElement && el.isContentEditable ? el : null;
	};
	const describe = (el: HTMLElement): Field => {
		const type = el instanceof HTMLInputElement ? el.type : "text";
		const mode = el.inputMode || ({ number: "decimal", tel: "tel", email: "email", url: "url", search: "search" } as Record<string, string>)[type] || "text";
		let before = "";
		try {
			if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) before = el.value.slice(0, el.selectionStart ?? el.value.length);
			else before = String(getSelection()?.anchorNode?.textContent ?? "").slice(0, getSelection()?.anchorOffset);
		} catch { }
		const caps = !/^(email|url|password)$/.test(type) && !/^(email|url|none)$/.test(mode) && !/^(off|none)$/.test(el.getAttribute("autocapitalize") ?? "") && /(^|[.!?]\s+|\n)$/.test(before);
		return { mode, enter: el.enterKeyHint || (type === "search" ? "search" : ""), caps };
	};
	/**
	 * На телефоне фокус меняется, когда палец уже поднят, а у мыши сразу при нажатии. Если тут же показать или спрятать
	 * клавиатуру, страница сдвинется, кнопка уедет из-под курсора, и click не случится. Поэтому ждём отпускания.
	 */
	let pressed = false;
	const late: (() => void)[] = [];
	const calm = (act: () => void) => { if (pressed) late.push(act); else act(); };
	const release = () => { if (!pressed) return; pressed = false; setTimeout(() => { if (!pressed) for (const act of late.splice(0)) act(); }); };
	window.addEventListener("pointerdown", event => { if (event.isTrusted) pressed = true; }, true);
	for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, event => { if (event.isTrusted) release(); }, true);
	// Отпустили за пределами приложения: событие могло не дойти
	window.addEventListener("pointermove", event => { if (event.isTrusted && !event.buttons) release(); }, true);
	window.addEventListener("pointerout", event => { if (event.isTrusted && !event.relatedTarget) release(); }, true);
	window.addEventListener("blur", event => { if (event.target === window) release(); });

	const field = (show: boolean) => {
		const el = editable(document.activeElement);
		if (!el || el.inputMode === "none") return tell({ field: null });
		tell({ field: describe(el), show });
		if (show) setTimeout(() => calm(() => el.scrollIntoView({ block: "nearest" })), 300);
	};
	// Без касания телефон клавиатуру не показывает, даже если приложение само вызвало focus()
	const touched = () => navigator.userActivation?.isActive ?? true;
	document.addEventListener("focusin", () => { const show = touched(); calm(() => field(show)); }, true);
	document.addEventListener("click", event => { if (editable(event.target as Element) || editable(document.activeElement)?.contains(event.target as Node)) field(true); }, true);
	// Когда фокус ушёл из самого окна, activeElement остаётся прежним и клавиатуру не прячем
	document.addEventListener("focusout", () => setTimeout(() => calm(() => { if (!editable(document.activeElement)) tell({ field: null }); })), true);

	const softKey = (key: string, android: boolean) => {
		const el = editable(document.activeElement);
		if (!el) return;
		const named = key === "Enter" || key === "Backspace";
		// Клавиатуры Android не сообщают странице, какая буква нажата
		const hidden = android && !named;
		const code = key === "Enter" ? 13 : key === "Backspace" ? 8 : hidden ? 229 : key.toUpperCase().charCodeAt(0);
		const fire = (type: string) => el.dispatchEvent(new KeyboardEvent(type, { key: hidden ? "Unidentified" : key, keyCode: code, which: code, bubbles: true, cancelable: true, composed: true } as KeyboardEventInit));
		if (fire("keydown") && (named && key !== "Enter" || fire("keypress"))) {
			if (key === "Backspace") document.execCommand("delete");
			else if (key !== "Enter") document.execCommand("insertText", false, key);
			else if (el instanceof HTMLInputElement) {
				// Отправка формы по Enter: через кнопку, а без неё только если поле одно
				const form = el.form, submit = form?.querySelector<HTMLElement>("button:not([type]), [type=submit], [type=image]");
				el.dispatchEvent(new Event("change", { bubbles: true }));
				if (submit) submit.click();
				else if (form && form.querySelectorAll("input:not([type=hidden])").length === 1) form.requestSubmit();
			} else document.execCommand(el instanceof HTMLTextAreaElement ? "insertLineBreak" : "insertParagraph");
		}
		fire("keyup");
		if (editable(document.activeElement)) field(false);
	};

	const command = (message: ToApp) => {
		if ("run" in message) run(message.run, message.code);
		else if ("complete" in message) complete(message.complete, message.path, message.prefix);
		else if ("serverless" in message) calls.get(message.serverless)?.(message);
		else if ("conditions" in message) { conditions.apply(message.conditions); tell({ applied: message.ack }); }
		else if ("key" in message) softKey(message.key, message.android);
		else editable(document.activeElement)?.blur();
	};

	window.addEventListener("message", event => {
		if (event.source !== emulator || event.origin !== host) return;
		event.stopImmediatePropagation();
		if (event.data?.tgConsole) return command(event.data.tgConsole);
		conditions.receive(() => deliver(event.data));
	}, true);
})();
