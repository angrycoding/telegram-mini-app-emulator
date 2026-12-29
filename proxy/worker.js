// Прокси Bot API для Telegram Mini App Emulator на Cloudflare Workers.
//
// Бот ходит сюда вместо https://api.telegram.org. Запросы уходят в настоящий Telegram, а прокси:
//  - добавляет в getUpdates обновления из эмулятора (sendData, контакт, оплата…);
//  - сам отвечает на методы с идентификаторами эмулятора (answerWebAppQuery, answerPreCheckoutQuery…);
//  - запоминает счета и подготовленные сообщения, чтобы эмулятор показал их содержимое.
//
// Состояние каждого бота живёт в своём Durable Object. Его время оплачивается, пока он активен, поэтому
// долгие ожидания (getUpdates, связь с эмулятором) держатся на WebSocket с гибернацией: объект при этом спит.
import { DurableObject } from "cloudflare:workers";

/** С этого начинаются все query_id, которые выдал эмулятор */
const EMULATOR_ID = "AAEmu";
const WEEK = 7 * 24 * 3600 * 1000;
/** Тело больше этого передаём, не разбирая: там файлы */
const PARSE_LIMIT = 1024 * 1024;

export class BotRoom extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env);
		this.checkouts = new Map();
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
		ctx.blockConcurrencyWhile(async () => { this.state = await ctx.storage.get("state") ?? null; });
	}

	save() { return this.ctx.storage.put("state", this.state); }

	/** Комната есть только у ботов, чей токен подтвердил Telegram */
	async ready() {
		if (!this.state) return false;
		if (Date.now() - this.state.usedAt > 3600_000) {
			this.state.usedAt = Date.now();
			await this.save();
		}
		return true;
	}

	async create() {
		if (this.state) return;
		// У бота своя сплошная нумерация обновлений: настоящие и из эмулятора идут вперемешку
		this.state = { nextId: Math.floor(Date.now() / 1000), queue: [], usedAt: Date.now() };
		await this.save();
		await this.ctx.storage.setAlarm(Date.now() + WEEK);
	}

	/** Данные бота, которым не пользуются неделю, удаляются */
	async alarm() {
		const left = (this.state?.usedAt ?? 0) + WEEK - Date.now();
		if (left > 0) return this.ctx.storage.setAlarm(Date.now() + left);
		await this.ctx.storage.deleteAll();
		this.state = null;
	}

	updates(limit) {
		return this.state.queue.slice(0, limit).map(i => ({ ...i.update, update_id: i.id }));
	}

	/** Подтверждает обновления до offset. Возвращает ожидающие и offset для настоящего Telegram */
	async take(offset, limit) {
		const { state } = this;
		if (offset > 0 && state.queue.some(i => i.id < offset)) {
			for (const i of state.queue) if (i.id < offset && i.real !== undefined) state.upstreamOffset = i.real + 1;
			state.queue = state.queue.filter(i => i.id >= offset);
			await this.save();
		}
		return { updates: this.updates(limit), offset: state.upstreamOffset ?? (offset < 0 ? offset : undefined) };
	}

	async addReal(list, limit) {
		const known = new Set(this.state.queue.map(i => i.real));
		for (const { update_id, ...update } of list) {
			if (!known.has(update_id)) this.state.queue.push({ id: this.state.nextId++, real: update_id, update });
		}
		if (list.length) await this.save();
		return this.updates(limit);
	}

	async inject(update) {
		this.state.queue.push({ id: this.state.nextId++, update });
		await this.save();
		for (const ws of this.ctx.getWebSockets("poll")) ws.send("update");
	}

	report(event) {
		for (const ws of this.ctx.getWebSockets("emulator")) ws.send(JSON.stringify(event));
	}

	intercept(id, method, params) {
		this.checkouts.get(id)?.(params);
		this.report({ type: "intercepted", method, params });
	}

	remember(kind, id, value) { return this.ctx.storage.put(`${kind}:${id}`, value); }
	async record(kind, id) { return await this.ctx.storage.get(`${kind}:${id}`) ?? null; }

	/** Как в Telegram: бот должен ответить на pre_checkout_query за 10 секунд */
	async checkout(query) {
		const answer = new Promise(done => {
			const timer = setTimeout(() => done({ ok: false, error_message: "Бот не ответил на pre_checkout_query за 10 секунд" }), 10000);
			this.checkouts.set(query.id, p => {
				clearTimeout(timer);
				done({ ok: String(p.ok) === "true", error_message: p.error_message });
			});
		});
		await this.inject({ pre_checkout_query: query });
		const result = await answer;
		this.checkouts.delete(query.id);
		return result;
	}

	fetch(request) {
		const role = new URL(request.url).pathname.slice(1);
		const [client, server] = Object.values(new WebSocketPair());
		this.ctx.acceptWebSocket(server, [role]);
		// Обновление могло прийти, пока опрос подключался
		if (role === "poll" && this.state?.queue.length) server.send("update");
		return new Response(null, { status: 101, webSocket: client, headers: role === "emulator" ? { "sec-websocket-protocol": "emulator" } : {} });
	}
	webSocketMessage() { }
	webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { } }
	webSocketError() { }
}

const fail = (status, description) => Response.json({ ok: false, error_code: status, description }, { status });

const sha256 = async text => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
	.map(b => b.toString(16).padStart(2, "0")).join("");
/** Имя комнаты — хеш, чтобы сам токен нигде не хранился */
const roomByHash = (env, hash) => env.ROOMS.get(env.ROOMS.idFromName(hash));

const telegram = (env, token, method, params, signal) => fetch(`${env.TELEGRAM_API ?? "https://api.telegram.org"}/bot${token}/${method}`, {
	method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(params ?? {}), signal,
});

/** Комната бота или ответ с ошибкой, если Telegram не признал токен */
const openRoom = async (env, token) => {
	const room = roomByHash(env, await sha256(token));
	if (!await room.ready()) {
		const r = await telegram(env, token, "getMe");
		if (!r.ok) return new Response(r.body, r);
		await room.create();
	}
	return room;
};

const readParams = async (url, type, body) => {
	const params = Object.fromEntries(url.searchParams);
	if (!body?.byteLength || !type) return params;
	if (type.includes("json")) return { ...params, ...JSON.parse(new TextDecoder().decode(body)) };
	const form = await new Response(body, { headers: { "content-type": type } }).formData();
	for (const [k, v] of form) params[k] = typeof v === "string" ? v : `[файл ${v.name}]`;
	for (const [k, v] of Object.entries(params)) {
		if (/^[[{]/.test(v) && !v.startsWith("[файл")) try { params[k] = JSON.parse(v); } catch { }
	}
	return params;
};

const getUpdates = async (env, token, room, params) => {
	const limit = Math.min(100, Number(params.limit) || 100);
	const { updates, offset } = await room.take(Number(params.offset) || 0, limit);
	const reply = result => Response.json({ ok: true, result });
	if (updates.length) return reply(updates);

	// Ждём Telegram, но прерываемся, если пришло обновление из эмулятора. Прерванный запрос ничего
	// не подтверждает, поэтому настоящие обновления не теряются.
	const abort = new AbortController();
	const ws = (await room.fetch("https://room/poll", { headers: { upgrade: "websocket" } })).webSocket;
	ws.accept();
	ws.addEventListener("message", () => abort.abort());
	try {
		const { offset: _, ...rest } = params;
		const r = await telegram(env, token, "getUpdates", {
			...rest, timeout: Math.min(50, Number(params.timeout) || 0), ...(offset !== undefined && { offset }),
		}, abort.signal);
		const data = await r.json();
		if (!data.ok) return Response.json(data, { status: r.status });
		return reply(await room.addReal(data.result, limit));
	} catch (e) {
		if (!abort.signal.aborted) throw e;
		return reply(await room.addReal([], limit));
	} finally {
		ws.close(1000);
	}
};

const REMEMBER = {
	createInvoiceLink: (p, r) => ["invoice", String(r).split("/").pop().replace(/^\$/, ""), p],
	savePreparedInlineMessage: (p, r) => ["message", r.id, p.result],
	savePreparedKeyboardButton: (p, r) => ["button", r.id, p.button],
};

const botRequest = async (request, env, ctx, url, token, method) => {
	const room = await openRoom(env, token);
	if (room instanceof Response) return room;
	const type = request.headers.get("content-type");
	const big = Number(request.headers.get("content-length") ?? 0) > PARSE_LIMIT;
	const body = !request.body ? undefined : big ? request.body : await request.arrayBuffer();
	const params = await readParams(url, big ? null : type, big ? null : body);
	if (method.toLowerCase() === "getupdates") return getUpdates(env, token, room, params);

	const emulated = Object.values(params).find(v => typeof v === "string" && v.startsWith(EMULATOR_ID));
	if (emulated) {
		await room.intercept(emulated, method, params);
		return Response.json({ ok: true, result: method.toLowerCase() === "answerwebappquery" ? { inline_message_id: `${EMULATOR_ID}Message` } : true });
	}

	const r = await fetch(`${env.TELEGRAM_API ?? "https://api.telegram.org"}${url.pathname}${url.search}`, {
		method: request.method, headers: type ? { "content-type": type } : {}, body: body && (big || body.byteLength) ? body : undefined,
	});
	const text = await r.text();
	let data;
	try { data = JSON.parse(text); } catch { }
	if (data) {
		// Запись нужна до ответа: бот сразу отдаст ссылку приложению
		if (data.ok && REMEMBER[method]) await room.remember(...REMEMBER[method](params, data.result));
		ctx.waitUntil(room.report({ type: "call", method, params, ok: data.ok, error: data.description }));
	}
	return new Response(text, { status: r.status, headers: { "content-type": r.headers.get("content-type") ?? "application/json" } });
};

const emulatorRequest = async (request, env, url) => {
	// WebSocket в браузере не умеет слать заголовки, поэтому вместо токена приходит его хеш в подпротоколе
	if (url.pathname === "/emulator/ws") {
		const [name, hash] = (request.headers.get("sec-websocket-protocol") ?? "").split(",").map(s => s.trim());
		if (request.headers.get("upgrade") !== "websocket" || name !== "emulator" || !/^[0-9a-f]{64}$/.test(hash)) return fail(400, "Bad Request");
		const room = roomByHash(env, hash);
		if (!await room.ready()) return fail(401, "Unauthorized");
		return room.fetch("https://room/emulator", { headers: { upgrade: "websocket" } });
	}
	// Свой заголовок закрывает доступ с сайтов: он требует preflight, который мы не разрешаем
	const token = request.headers.get("x-emulator-token");
	if (!token) return fail(403, "Forbidden");
	const room = await openRoom(env, token);
	if (room instanceof Response) return room;
	switch (url.pathname) {
		case "/emulator/connect": return Response.json({ ok: true });
		case "/emulator/update":
			await room.inject(await request.json());
			return Response.json({ ok: true });
		case "/emulator/record": return Response.json(await room.record(url.searchParams.get("kind"), url.searchParams.get("id")));
		case "/emulator/checkout": return Response.json(await room.checkout(await request.json()));
	}
	return fail(404, "Not Found");
};

export default {
	async fetch(request, env, ctx) {
		const url = new URL(request.url);
		try {
			if (url.pathname.startsWith("/emulator/")) return await emulatorRequest(request, env, url);
			const [, token, method] = /^\/bot(\d+:[\w-]+)\/(\w+)$/.exec(url.pathname) ?? [];
			if (token) return await botRequest(request, env, ctx, url, token, method);
			if (/^\/file\/bot\d+:/.test(url.pathname)) return await fetch((env.TELEGRAM_API ?? "https://api.telegram.org") + url.pathname);
			return fail(404, "Not Found");
		} catch (e) {
			// Без адреса запроса: в нём токен
			console.error(e instanceof Error ? e.message.replace(/bot\d+:[\w-]+/g, "bot<token>") : "error");
			return fail(502, "Прокси не смог выполнить запрос");
		}
	},
};
