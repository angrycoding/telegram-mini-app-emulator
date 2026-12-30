export type Network = "online" | "slow" | "offline";
/**
 * Телефон усыпил свёрнутое приложение. cut: соединения закрылись, и сервер это видит.
 * silent: сервер считает приложение живым, но оно не отвечает, как бывает на настоящем телефоне.
 */
export type Sleep = "" | "cut" | "silent";
export interface Conditions { network: Network; asleep: Sleep }

/** Сколько ждёт ответ при медленной сети, мс */
const LATENCY = 2000;
/** Обновление кода при разработке: без этих соединений Vite и Next перезагружают страницу */
const isDevSocket = (url: string, protocols: unknown) => /^vite-/.test(String(protocols)) || /\/_next\/(webpack-)?hmr/.test(url);
const isLocal = (url: string) => /^(blob|data):/i.test(url);

/**
 * Плохая сеть и сон внутри приложения. Настоящее замедление в Chrome требует разрешения debugger, поэтому
 * подменяем то, чем приложение ходит в сеть само. Пока сеть есть и приложение не спит, всё идёт напрямую.
 */
export const phoneConditions = (initial: Network, ios: boolean) => {
	const win = window as any;
	const later: (run: () => void, ms?: number) => void = window.setTimeout.bind(window);
	let network = initial, asleep = false, awake = Promise.resolve(), wake = () => { };
	/** Обрывают запросы: первый при потере сети, второй при засыпании */
	let lost = new AbortController(), doze = new AbortController();
	const failure = () => new TypeError(ios ? "Load failed" : "Failed to fetch");
	/** Спящее приложение узнаёт об обрыве, когда проснётся */
	const whenAwake = (run: () => void) => { if (asleep) void awake.then(run); else run(); };

	// ---------- таймеры: во сне не срабатывают, просроченные выполняются после пробуждения ----------

	const held = new Map<string, () => void>();
	const timer = (start: string, stop: string, kind: string) => {
		const begin = win[start], end = win[stop];
		win[start] = function (callback: unknown, ...rest: unknown[]) {
			if (typeof callback !== "function") return begin.call(window, callback, ...rest);
			const id = begin.call(window, function (this: unknown, ...args: unknown[]) {
				if (asleep) held.set(kind + id, () => callback.apply(this, args));
				else callback.apply(this, args);
			}, ...rest);
			return id;
		};
		win[stop] = (id: unknown) => { held.delete(kind + id); end.call(window, id); };
	};
	timer("setTimeout", "clearTimeout", "timer");
	timer("setInterval", "clearInterval", "timer");
	timer("requestAnimationFrame", "cancelAnimationFrame", "frame");

	// ---------- fetch ----------

	const realFetch = window.fetch;
	window.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
		const [input, init] = args, request = input instanceof Request ? input : undefined;
		if (isLocal(request?.url ?? String(input))) return Reflect.apply(realFetch, this, args);
		if (network === "offline") return Promise.reject(failure());
		const own = init?.signal ?? request?.signal;
		// Запросы с keepalive для того и нужны, чтобы пережить закрытие
		const signals = [...(own ? [own] : []), lost.signal, ...(init?.keepalive ?? request?.keepalive ? [] : [doze.signal])];
		const start = (): Promise<Response> => Reflect.apply(realFetch, this, [input, Object.assign(Object.create(init ?? null), { signal: AbortSignal.any(signals) })]);
		const answer = network === "slow" ? new Promise<void>(done => later(done, LATENCY)).then(start) : start();
		return answer.then(
			value => asleep ? awake.then(() => value) : value,
			error => { if (asleep) return awake.then(() => { throw error; }); throw error; },
		);
	};
	const beacon = navigator.sendBeacon;
	Navigator.prototype.sendBeacon = function (...args) { return network === "offline" || beacon.apply(this, args); };

	// ---------- XMLHttpRequest ----------

	const requests = new Set<{ fail(): void; mute(): void }>();
	win.XMLHttpRequest = class XMLHttpRequest extends window.XMLHttpRequest {
		#muted = false;
		#async = true;
		#local = false;
		/** Меняется с каждым open, abort и обрывом: отложенная отправка сверяется с ним */
		#turn = 0;
		#waiting = false;
		constructor() {
			super();
			for (const type of ["readystatechange", "progress", "load", "error", "timeout", "abort", "loadend"]) this.addEventListener(type, event => { if (this.#muted) event.stopImmediatePropagation(); });
			this.addEventListener("loadend", () => requests.delete(this));
		}
		open(method: string, url: string | URL, async = true, ...rest: [string?, string?]) {
			requests.delete(this);
			this.#turn++; this.#waiting = false; this.#async = async; this.#local = isLocal(String(url));
			delete (this as any).readyState;
			super.open(method, url, async, ...rest);
		}
		send(body?: any) {
			if (this.#local || network === "online" && !this.#async) return super.send(body);
			if (!this.#async) {
				if (network === "offline") throw new DOMException("Failed to execute 'send' on 'XMLHttpRequest'", "NetworkError");
				return super.send(body);
			}
			requests.add(this);
			if (network === "online") return super.send(body);
			const turn = this.#turn, offline = network === "offline";
			this.#waiting = true;
			later(() => {
				if (turn !== this.#turn) return;
				this.#waiting = false;
				if (offline) this.fail(); else super.send(body);
			}, offline ? 0 : LATENCY);
		}
		abort() {
			const waiting = this.#waiting;
			this.#turn++; this.#waiting = false;
			requests.delete(this);
			super.abort();
			if (waiting) for (const type of ["abort", "loadend"]) this.dispatchEvent(new ProgressEvent(type));
		}
		/** Запрос идёт дальше, но приложение о нём ничего не слышит */
		mute() { this.#muted = true; }
		fail() {
			if (!requests.delete(this)) return;
			const turn = ++this.#turn;
			this.#waiting = false;
			this.#muted = true; super.abort(); this.#muted = false;
			Object.defineProperty(this, "readyState", { value: 4, configurable: true });
			whenAwake(() => {
				if (turn !== this.#turn) return;
				this.dispatchEvent(new Event("readystatechange"));
				for (const type of ["error", "loadend"]) this.dispatchEvent(new ProgressEvent(type));
			});
		}
	};

	// ---------- WebSocket ----------

	const sockets = new Set<{ cut(silent?: boolean): void }>();
	/** События, которые отправили мы сами */
	const ours = new WeakSet<Event>();
	/** Очередь с задержкой: порядок сообщений не меняется, даже если сеть уже ускорилась */
	const lane = () => {
		const queue: (() => void)[] = [];
		let due = 0;
		return {
			get busy() { return network === "slow" || queue.length > 0; },
			push(run: () => void) {
				const now = performance.now();
				due = Math.max(due, network === "slow" ? now + LATENCY / 2 : now);
				queue.push(run);
				// Таймеры округляют время и могут сработать не по порядку, поэтому каждый берёт первое из очереди
				later(() => queue.shift()!(), due - now);
			},
		};
	};
	win.WebSocket = class WebSocket extends window.WebSocket {
		#dead = false;
		#in = lane();
		#out = lane();
		constructor(url: string | URL, protocols?: string | string[]) {
			const dev = isDevSocket(String(url), protocols), down = network === "offline" && !dev;
			// Без сети соединение должно сорваться само, поэтому ведём его на несуществующий адрес
			super(down ? "wss://offline.invalid" : url, protocols);
			if (down) Object.defineProperty(this, "url", { value: String(url), configurable: true });
			if (dev) return;
			sockets.add(this);
			for (const type of ["open", "message", "error", "close"]) this.addEventListener(type, event => {
				if (ours.has(event)) return;
				if (type === "close") sockets.delete(this);
				if (this.#dead) {
					// После пробуждения телефон уже не знает это соединение: сервер узнает об этом, когда что-нибудь пришлёт
					if (type === "message" && !asleep) super.close();
					return event.stopImmediatePropagation();
				}
				if (!this.#in.busy) return;
				event.stopImmediatePropagation();
				const copy = event instanceof MessageEvent ? new MessageEvent(type, { data: event.data, origin: event.origin })
					: event instanceof CloseEvent ? new CloseEvent(type, { code: event.code, reason: event.reason, wasClean: event.wasClean }) : new Event(type);
				this.#in.push(() => { if (!this.#dead) this.#fire(copy); });
			});
		}
		#fire(event: Event) { ours.add(event); this.dispatchEvent(event); }
		send(data: any) {
			if (this.#dead || !this.#out.busy || this.readyState !== 1) return super.send(data);
			this.#out.push(() => { if (!this.#dead && super.readyState === 1) super.send(data); });
		}
		close(code?: number, reason?: string) {
			const end = () => code === undefined ? super.close() : super.close(code, reason);
			if (!this.#dead && this.#out.busy && this.readyState === 1) this.#out.push(end); else end();
		}
		/** Связь пропала: приложение видит код 1006, как при настоящем обрыве. silent: сервер об этом не знает */
		cut(silent = false) {
			sockets.delete(this);
			if (this.#dead) return;
			this.#dead = true;
			if (!silent) super.close();
			Object.defineProperty(this, "readyState", { value: 3, configurable: true });
			whenAwake(() => { this.#fire(new Event("error")); this.#fire(new CloseEvent("close", { code: 1006, wasClean: false })); });
		}
	};

	// ---------- состояние ----------

	const getter = (proto: object, key: string, own: () => unknown) => {
		const original = Object.getOwnPropertyDescriptor(proto, key)!.get!;
		Object.defineProperty(proto, key, { configurable: true, enumerable: true, get() { return own() ?? original.call(this); } });
	};
	let hidden = false;
	getter(Navigator.prototype, "onLine", () => network === "offline" ? false : undefined);
	getter(Document.prototype, "hidden", () => hidden || undefined);
	getter(Document.prototype, "visibilityState", () => hidden ? "hidden" : undefined);
	const show = (visible: boolean) => { hidden = !visible; document.dispatchEvent(new Event("visibilitychange", { bubbles: true })); };
	const failRequests = () => { for (const it of [...requests]) it.fail(); };
	const cutSockets = (silent = false) => { for (const it of [...sockets]) it.cut(silent); };
	const dropRequests = () => { doze.abort(failure()); doze = new AbortController(); failRequests(); };
	let silent = false;

	/** События Telegram, пришедшие во сне */
	let mail: (() => void)[] = [];
	return {
		receive(run: () => void) { if (asleep) mail.push(run); else run(); },
		apply(next: Conditions) {
			const before = network;
			network = next.network;
			if ((network === "offline") !== (before === "offline")) window.dispatchEvent(new Event(network === "offline" ? "offline" : "online"));
			if (network === "offline" && before !== "offline") {
				lost.abort(failure()); lost = new AbortController();
				failRequests(); cutSockets();
			}
			if (next.asleep && !asleep) {
				show(false);
				asleep = true;
				awake = new Promise(done => { wake = done; });
				silent = next.asleep === "silent";
				if (silent) for (const it of requests) it.mute();
				else dropRequests();
				cutSockets(silent);
			} else if (!next.asleep && asleep) {
				if (silent) dropRequests();
				asleep = false;
				wake();
				show(true);
				for (const run of mail.splice(0)) run();
				later(() => {
					for (const key of [...held.keys()]) {
						const run = held.get(key);
						held.delete(key);
						try { run?.(); } catch (e) { reportError(e); }
					}
				});
			}
		},
	};
};
