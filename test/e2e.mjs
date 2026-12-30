// Сквозной тест: собранное расширение в настоящем Chromium, приложение с официальным SDK и с @tma.js/bridge.
// Нужен собранный dist. Свой браузер можно указать через CHROMIUM_PATH.
import assert from "node:assert/strict";
import { createHash, createHmac, createPublicKey, verify } from "node:crypto";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "dist");
const sdk = readFileSync(path.join(root, "test/fixtures/telegram-web-app.js"));
const tma = readFileSync(path.join(root, "node_modules/@tma.js/bridge/dist/index.iife.js"));
const TOKEN = "123456:TEST-token";

const seen = {};
/** Воркер или вкладку закрывают посреди запроса: тело не дочитать, и это не ошибка теста */
const body = async req => {
	let raw = "";
	try { for await (const c of req) raw += c; } catch (e) {
		if (e.code !== "ECONNRESET") throw e;
		console.log(`(оборван запрос ${req.method} ${req.url.replace(/bot[^/]+/, "bot…")}, прочитано ${raw.length} байт из ${req.headers["content-length"] ?? "?"})`);
		return null;
	}
	return raw;
};
const server = http.createServer(async (req, res) => {
	const url = new URL(req.url, "http://localhost");
	if (url.pathname === "/sdk.js") return res.end(sdk);
	if (url.pathname === "/api/hello") {
		seen.api = req.headers.authorization;
		return res.setHeader("content-type", "application/json").end(JSON.stringify({ ok: true, result: "hi" }));
	}
	if (url.pathname === "/hook") {
		const raw = await body(req); if (raw === null) return;
		seen.hook = { secret: req.headers["x-telegram-bot-api-secret-token"], body: JSON.parse(raw) };
		return res.end("ok");
	}
	if (url.pathname === "/tma.js") return res.end(tma);
	if (url.pathname === "/own.woff2") return res.end(readFileSync(path.join(root, "fonts/inter-latin.woff2")));
	if (url.pathname === "/fonts.css") return setTimeout(() => res.setHeader("content-type", "text/css").end("#link { font-family: system-ui }"), 200);
	if (url.pathname === "/fonts") return res.setHeader("content-type", "text/html; charset=utf-8").end(`<!doctype html><link rel="stylesheet" href="/fonts.css"><style>
		@layer base { #layer { font-family: Georgia, serif } }
		:root { --font: system-ui, sans-serif } #var { font-family: var(--font) } #short { font: 700 20px/1 -apple-system, system-ui }
		@media all { #media { font-family: sans-serif } } #serif { font-family: serif }
		@font-face { font-family: Own; src: url(/own.woff2) } #own { font-family: Own, system-ui }
		${url.searchParams.has("roboto") ? "@font-face { font-family: Roboto; src: url(/own.woff2) } #roboto { font-family: Roboto }" : ""}
		</style>${["none", "link", "layer", "var", "short", "media", "serif", "own", "roboto", "rule"].map(id => `<p id="${id}">Hello</p>`).join("")}
		<p id="ru">Привет ґ</p><p id="inline" style="font-family: system-ui">Hello</p><button id="button">Hello</button>
		<script>const s = document.createElement("style"); document.head.append(s); s.sheet.insertRule("#rule { font-family: system-ui }")</script>`);
	if (url.pathname === "/hang") return;
	if (["/favicon.ico", "/i.png"].includes(url.pathname)) return res.writeHead(404).end();
	seen[url.pathname] = { ua: req.headers["user-agent"], cookie: req.headers.cookie, lang: req.headers["accept-language"] };
	const headers = { ...(url.pathname === "/csp" && { "content-security-policy": "script-src 'self'" }), "content-type": "text/html", "set-cookie": "sid=1; SameSite=Strict; Path=/" };
	if (url.pathname === "/strict") {
		headers["x-frame-options"] = "DENY";
		headers["content-security-policy"] = "frame-ancestors 'none'";
	}
	res.writeHead(200, headers);
	if (url.pathname === "/focus") return res.end(`<!doctype html><input id="a"><script>onload = () => a.focus()</script>`);
	const script = url.pathname === "/tma" ? "/tma.js" : url.pathname === "/none" ? "" : "/sdk.js";
	res.end(`<!doctype html><title>app</title>${script && `<script src="${script}"></script>`}<body><h1>Mini App</h1></body>`);
});
/** Эхо по WebSocket: короткие текстовые сообщения без разбора остального протокола */
const socketsOpen = new Map(), socketsHeard = [];
server.on("upgrade", (req, socket) => {
	const accept = createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
	const protocol = req.headers["sec-websocket-protocol"];
	socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n${protocol ? `Sec-WebSocket-Protocol: ${protocol}\r\n` : ""}\r\n`);
	socketsOpen.set(req.url, text => socket.write(Buffer.concat([Buffer.from([0x81, text.length]), Buffer.from(text)])));
	socket.on("error", () => { });
	socket.on("close", () => socketsOpen.delete(req.url));
	socket.on("data", data => {
		while (data.length >= 6) {
			const size = data[1] & 127, mask = data.subarray(2, 6), text = Buffer.from(data.subarray(6, 6 + size).map((b, i) => b ^ mask[i % 4]));
			if ((data[0] & 15) === 8) return socket.end(Buffer.from([0x88, 0]));
			socketsHeard.push(`${req.url} ${text}`);
			socket.write(Buffer.concat([Buffer.from([0x81, size]), text]));
			data = data.subarray(6 + size);
		}
	});
});
await new Promise(r => server.listen(0, r));
const origin = `http://localhost:${server.address().port}`;

// Поддельный api.telegram.org для прокси
const upstreamCalls = [];
let realUpdates = [{ update_id: 500, message: { text: "настоящее" } }];
const telegram = http.createServer(async (req, res) => {
	const raw = await body(req); if (raw === null) return;
	const method = req.url.split("/").pop(), p = raw ? JSON.parse(raw) : {};
	upstreamCalls.push({ method, p });
	if (!req.url.startsWith(`/bot${TOKEN}/`)) return res.writeHead(401).end(JSON.stringify({ ok: false, error_code: 401, description: "Unauthorized" }));
	const ok = result => res.end(JSON.stringify({ ok: true, result }));
	if (method === "getMe") return ok({ id: 123456, first_name: "Живой бот", username: "live_bot", supports_inline_queries: false });
	if (method === "getWebhookInfo") return ok({ url: "" });
	if (method === "createInvoiceLink") return ok("https://t.me/$INV1");
	if (method === "savePreparedInlineMessage") return ok({ id: "PM1" });
	if (method === "sendMessage") return ok({ message_id: 1 });
	if (method === "getUpdates") {
		realUpdates = realUpdates.filter(u => u.update_id >= (p.offset ?? 0));
		if (realUpdates.length) return ok(realUpdates);
		const timer = setTimeout(() => ok([]), (p.timeout ?? 0) * 1000);
		return res.on("close", () => clearTimeout(timer));
	}
	res.writeHead(400).end(JSON.stringify({ ok: false, description: "Bad Request: chat not found" }));
});
await new Promise(r => telegram.listen(0, r));
// Настоящий воркер в локальном workerd
const startProxy = async () => {
	const probe = http.createServer().listen(0, "127.0.0.1");
	await new Promise(r => probe.on("listening", r));
	const { port } = probe.address();
	await new Promise(r => probe.close(r));
	const child = spawn(process.execPath, [path.join(root, "proxy/node_modules/wrangler/bin/wrangler.js"), "dev", "--port", port, "--ip", "127.0.0.1",
		"--inspector-port", "0", "--persist-to", path.join(profile, "worker"), "--var", `TELEGRAM_API:http://127.0.0.1:${telegram.address().port}`],
	{ cwd: path.join(root, "proxy"), env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" } });
	let out = "";
	child.stdout.on("data", d => out += d); child.stderr.on("data", d => out += d);
	const url = `http://127.0.0.1:${port}`;
	for (let i = 0; i < 150; i++) {
		if (await fetch(url).then(() => true, () => false)) return { child, url };
		await new Promise(r => setTimeout(r, 100));
	}
	child.kill();
	throw new Error(`воркер не запустился:\n${out}`);
};

const profile = mkdtempSync(path.join(tmpdir(), "tg-emulator-"));
const executablePath = process.env.CHROMIUM_PATH ?? ["/opt/pw-browsers/chromium"].find(p => existsSync(p));
const ctx = await chromium.launchPersistentContext(profile, {
	...(executablePath ? { executablePath } : { channel: "chromium" }),
	headless: true, viewport: { width: 1280, height: 1000 },
	env: { ...process.env, LANGUAGE: "ru" },
	args: ["--lang=ru", `--disable-extensions-except=${dist}`, `--load-extension=${dist}`, "--host-resolver-rules=MAP app.test 127.0.0.1"],
});
ctx.setDefaultTimeout(6000);
const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker");
const base = worker.url().replace("background.js", "emulator.html");

// Каждому тесту свой origin (*.localhost), чтобы настройки и данные не пересекались
const open = async (name, pathname = "/", settings = {}, data) => {
	const appOrigin = origin.replace("localhost", `${name}.localhost`);
	await worker.evaluate(o => chrome.storage.local.set(o), {
		[`settings:${appOrigin}`]: settings,
		...(data && { [`data:${appOrigin}:99281932`]: data }),
	});
	const page = await ctx.newPage();
	const errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.goto(`${base}?url=${encodeURIComponent(appOrigin + pathname)}`);
	const app = async () => {
		const el = await page.waitForSelector("iframe");
		const frame = await el.contentFrame();
		await frame.waitForFunction(() => document.readyState === "complete" && location.href !== "about:blank");
		return frame;
	};
	return { page, app, errors, appOrigin, dialog: () => page.getByRole("dialog"), press: t => page.getByRole("dialog").getByRole("button", { name: t, exact: true }).click() };
};
// Начинает вызов с callback внутри приложения, чтобы успеть ответить в интерфейсе Telegram
const call = (frame, body) => frame.evaluate(b => { window.__r = new Promise((done, fail) => { try { new Function("W", "done", b)(Telegram.WebApp, done); } catch (e) { fail(e); } }); window.__r.catch(() => { }); }, body);
const result = frame => frame.evaluate(() => window.__r);
const run = async (frame, body) => { await call(frame, body); return result(frame); };

const tmaTest = async (platform, device) => {
	const t = await open(`tma-${platform}`, "/tma", { platform, device });
	const f = await t.app();
	const r = await f.evaluate(async () => {
		const B = window.tmajs.bridge;
		const lp = B.retrieveLaunchParams();
		const theme = await new Promise(ok => { B.onEvent("theme_changed", ok); B.postEvent("web_app_request_theme"); });
		return { platform: lp.tgWebAppPlatform, theme };
	});
	assert.equal(r.platform, platform); assert.equal(r.theme.theme_params.bg_color, "#ffffff");
	return t;
};

async function scrollbarTest(device, platform, expected) {
	// Playwright сам прячет полосы, поэтому нужен браузер без этого
	const dir = mkdtempSync(path.join(tmpdir(), "tg-emulator-bars-"));
	const other = await chromium.launchPersistentContext(dir, {
		...(executablePath ? { executablePath } : { channel: "chromium" }), headless: true, env: { ...process.env, LANGUAGE: "ru" }, ignoreDefaultArgs: ["--hide-scrollbars"],
		args: ["--lang=ru", `--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
	});
	try {
		const sw = other.serviceWorkers()[0] ?? await other.waitForEvent("serviceworker"), page = await other.newPage();
		await sw.evaluate(o => chrome.storage.local.set(o), { [`settings:${origin}`]: { device, platform } });
		await page.goto("about:blank"); await page.goto(`${sw.url().replace("background.js", "emulator.html")}?url=${encodeURIComponent(origin)}`);
		const frame = await (await page.waitForSelector("iframe")).contentFrame();
		await frame.waitForFunction(() => window.Telegram?.WebApp && document.readyState === "complete");
		const taken = await frame.evaluate(() => {
			document.head.insertAdjacentHTML("beforeend", "<style>.own::-webkit-scrollbar { width: 7px; } .thin { scrollbar-width: thin; } .none { scrollbar-width: none; }</style>");
			document.body.innerHTML = `<div style="height:3000px"></div>`;
			const box = (parent, name = "") => {
				const el = document.createElement("div");
				el.className = name; el.style.cssText = "width:200px;height:50px;overflow-y:scroll"; el.innerHTML = `<p style="height:900px"></p>`;
				return parent.appendChild(el);
			};
			const plain = box(document.body), thin = box(document.body, "thin"), own = box(document.body, "own"), shadow = box(document.body.appendChild(document.createElement("div")).attachShadow({ mode: "open" }));
			return new Promise(done => setTimeout(() => done([innerWidth - document.documentElement.clientWidth, ...[plain, thin, shadow, own].map(e => 200 - e.clientWidth)]), 50));
		});
		// Появляется ли наша полоса, если прокрутить элемент, и пропадает ли потом
		const drawn = (find, name) => frame.evaluate(async ([find, name]) => {
			const layer = () => !!document.querySelector("tg-emulator-scrollbars"), wait = ms => new Promise(done => setTimeout(done, ms));
			const el = find === "page" ? document.scrollingElement : find === "shadow" ? [...document.querySelectorAll("div")].find(e => e.shadowRoot).shadowRoot.firstChild : document.querySelector(find);
			if (name !== undefined) el.className = name;
			el.scrollTop += 20; await wait(100);
			const during = layer(); await wait(1200);
			return [during, layer()];
		}, [find, name]);
		if (expected) {
			assert.deepEqual(taken, expected, device);
			for (const what of ["page", ".thin", "shadow"]) assert.deepEqual(await drawn(what), [true, false], `${device}: ${what}`);
			assert.deepEqual(await drawn(".thin", "none"), [false, false], "приложение спрятало полосу");
		} else {
			assert.ok(taken[0] > 0 && taken[1] > 0, "на компьютере полосы обычные");
			assert.deepEqual(await drawn("page"), [false, false]);
		}
		// Переменные моста не видны приложению
		assert.equal(await frame.evaluate(() => { try { return (0, eval)("typeof LOOK + typeof phoneScrollbars"); } catch (e) { return String(e); } }), "undefinedundefined");
		return { errors: [] };
	} finally {
		await other.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

const tests = {
	async "запуск, initData и подпись"() {
		const t = await open("launch", "/page?x=1#/route", { botToken: TOKEN, launchMode: "direct", startParam: "ref 1", chatType: "group" });
		const f = await t.app();
		const info = await f.evaluate(() => ({ data: Telegram.WebApp.initData, u: Telegram.WebApp.initDataUnsafe, v: Telegram.WebApp.version, p: Telegram.WebApp.platform, href: location.href, ua: navigator.userAgent, dark: Telegram.WebApp.colorScheme }));
		assert.equal(await f.evaluate(() => Telegram.WebView.isIframe), false);
		assert.equal(info.v, "10.1"); assert.equal(info.p, "ios"); assert.equal(info.dark, "light");
		assert.equal(info.u.user.id, 99281932); assert.equal(info.u.start_param, "ref 1"); assert.equal(info.u.chat_type, "group");
		assert.match(info.href, /\/page\?x=1&tgWebAppStartParam=ref\+1#\/route\?tgWebAppData=/);
		assert.match(info.ua, /iPhone/); assert.match(seen["/page"].ua, /iPhone/);
		assert.equal(await run(f, "W.Serverless.call('hello', {}, (e, r) => done(r))"), "hi");
		assert.equal(Buffer.from(seen.api.replace("TMA ", ""), "base64").toString(), info.data);
		const p = new URLSearchParams(info.data), hash = p.get("hash"); p.delete("hash");
		const check = [...p].map(([k, v]) => `${k}=${v}`).sort().join("\n");
		const secret = createHmac("sha256", "WebAppData").update(TOKEN).digest();
		assert.equal(hash, createHmac("sha256", secret).update(check).digest("hex"));
		return t;
	},
	async "запрет встраивания и SameSite=Strict cookie"() {
		const t = await open("strict", "/strict");
		await (await t.app()).waitForSelector("h1");
		await t.page.getByRole("button", { name: "Перезапустить", exact: true }).click();
		await t.page.waitForTimeout(300);
		await (await t.app()).waitForSelector("h1");
		assert.match(seen["/strict"].cookie ?? "", /sid=1/);
		return t;
	},
	async "состав initData для каждого способа запуска"() {
		const keys = {
			inline: ["query_id", "user"], direct: ["chat_type", "chat_instance", "start_param", "user"], keyboard: null, inlineQuery: null,
			attachment: ["query_id", "user", "chat", "start_param"], joinRequest: ["chat_join_request_query_id", "user", "chat"],
		};
		let last;
		for (const [launchMode, expected] of Object.entries(keys)) {
			last = await open(`mode-${launchMode.toLowerCase()}`, "/", { launchMode, startParam: "p" });
			const f = await last.app();
			const raw = await f.evaluate(() => Telegram.WebApp.initData);
			assert.deepEqual([...new URLSearchParams(raw).keys()].sort(), expected ? [...expected, "auth_date", "hash", "signature"].sort() : [], launchMode);
			if (launchMode === "direct") await f.waitForFunction(() => Telegram.WebApp.isExpanded);
			if (launchMode === "inline") assert.equal(await run(f, "W.readTextFromClipboard(done)"), null);
			if (launchMode === "keyboard") {
				await f.evaluate(() => Telegram.WebApp.sendData("payload"));
				await last.page.locator("iframe").waitFor({ state: "detached" });
			}
		}
		return last;
	},
	async "signature, порча подписи и ручной ввод initData"() {
		const t = await open("initdata", "/", { botToken: TOKEN });
		await t.page.getByRole("tab", { name: "initData" }).click();
		const publicKey = t.page.getByTestId("public-key");
		await publicKey.filter({ hasText: /^[0-9a-f]{64}$/ }).waitFor();
		const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(await publicKey.innerText(), "hex").toString("base64url") }, format: "jwk" });
		const valid = raw => {
			const p = new URLSearchParams(raw), hash = p.get("hash"); p.delete("hash");
			const line = q => [...q].map(([k, v]) => `${k}=${v}`).sort().join("\n");
			const secret = createHmac("sha256", "WebAppData").update(TOKEN).digest();
			const okHash = hash === createHmac("sha256", secret).update(line(p)).digest("hex");
			const signature = Buffer.from(p.get("signature"), "base64url"); p.delete("signature");
			return [okHash, verify(null, Buffer.from(`123456:WebAppData\n${line(p)}`), key, signature)];
		};
		const get = async () => {
			await t.page.getByRole("button", { name: /^Перезапустить/ }).click();
			await t.page.waitForTimeout(300);
			return (await t.app()).evaluate(() => Telegram.WebApp.initData);
		};
		assert.deepEqual(valid(await get()), [true, true]);
		await t.page.getByLabel("Испортить hash").check();
		assert.deepEqual(valid(await get()), [false, true]);
		await t.page.getByLabel("Испортить hash").uncheck();
		await t.page.getByLabel("Испортить signature").check();
		assert.deepEqual(valid(await get()), [true, false]);
		await t.page.getByLabel("Испортить signature").uncheck();
		await t.page.getByLabel("Возраст auth_date").selectOption("90000");
		const authDate = new URLSearchParams(await get()).get("auth_date");
		assert.ok(Date.now() / 1000 - authDate >= 90000);
		// ручной ввод: правка поля ломает подпись, «Подписать» чинит
		await t.page.getByLabel("Источник").selectOption("manual");
		await t.page.getByLabel("user", { exact: true }).fill('{"id":42,"first_name":"Fake"}');
		await t.page.getByTestId("verdict").filter({ hasText: "hash неверный" }).waitFor();
		assert.deepEqual(valid(await get()), [false, false]);
		await t.page.getByRole("button", { name: "Подписать", exact: true }).click();
		await t.page.getByTestId("verdict").filter({ hasText: "signature верная: ключ эмулятора" }).waitFor();
		const raw = await get();
		assert.deepEqual(valid(raw), [true, true]);
		assert.equal(JSON.parse(new URLSearchParams(raw).get("user")).id, 42);
		// чужая строка целиком
		await t.page.getByLabel("Строка initData").fill("user=%7B%22id%22%3A7%7D&auth_date=1&hash=abc");
		assert.equal(await get(), "user=%7B%22id%22%3A7%7D&auth_date=1&hash=abc");
		return t;
	},
	async "камера в Telegram Web"() {
		const t = await open("media", "/", { device: "weba", platform: "weba" });
		const f = await t.app();
		const state = f => f.evaluate(async () => (await navigator.permissions.query({ name: "camera" })).state);
		await call(f, "navigator.mediaDevices.getUserMedia({video:true}).catch(e => done(e.name))"); await t.press("Разрешить");
		assert.equal(await result(f), "NotAllowedError"); // как в клиенте: нужна перезагрузка
		await t.page.getByRole("button", { name: "Перезапустить", exact: true }).click();
		await t.page.waitForTimeout(300);
		assert.equal(await state(await t.app()), "granted");
		return t;
	},
	async "связь с ботом через прокси Cloudflare"() {
		const { child, url } = await startProxy();
		const api = async (method, p = {}) => (await fetch(`${url}/bot${TOKEN}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) })).json();
		// Бот на long polling
		const updates = []; let offset, stop = false;
		const polling = (async () => {
			while (!stop) for (const u of (await api("getUpdates", { offset, timeout: 5 })).result) {
				updates.push(u); offset = u.update_id + 1;
				if (u.pre_checkout_query) await api("answerPreCheckoutQuery", { pre_checkout_query_id: u.pre_checkout_query.id, ok: u.pre_checkout_query.invoice_payload === "good", error_message: "нет товара" });
			}
		})().catch(() => { });
		const waitFor = async check => {
			for (let i = 0; i < 60; i++) { const u = updates.find(check); if (u) return u; await new Promise(r => setTimeout(r, 50)); }
			throw new Error(`бот не получил обновление: ${check}`);
		};
		try {
			const t = await open("bot", "/", { delivery: "proxy", proxyUrl: url });
			let f = await t.app();
			await t.page.getByRole("tab", { name: "Бот" }).click();
			// неверный токен, потом верный: больше пользователь ничего не делает
			await t.page.getByLabel("Токен").fill("111:WRONG-token");
			await t.page.getByTestId("bot-link").filter({ hasText: "не признал" }).waitFor();
			await t.page.getByLabel("Токен").fill(TOKEN);
			await t.page.getByTestId("bot-link").filter({ hasText: "на связи" }).waitFor();
			await t.page.getByTestId("bot-status").filter({ hasText: "@live_bot" }).waitFor();
			assert.equal(await t.page.getByLabel("Название").inputValue(), "Живой бот");
			await waitFor(u => u.message?.text === "настоящее");
			await t.page.getByRole("button", { name: "Написать боту" }).click();
			const start = await waitFor(u => u.message?.text === "/start");
			assert.equal(start.message.from.id, 99281932); assert.equal(start.message.entities[0].type, "bot_command");
			await t.page.getByRole("button", { name: "Вызвать", exact: true }).click();
			await t.page.getByTestId("bot-answer").filter({ hasText: "message_id" }).waitFor();
			// контакт
			await call(f, "W.requestContact(ok => done(ok))"); await t.press("Поделиться");
			assert.equal(await result(f), true);
			assert.equal((await waitFor(u => u.message?.contact)).message.contact.phone_number, "79991234567");
			// подготовленное сообщение видно в окне
			const prepared = await api("savePreparedInlineMessage", { user_id: 99281932, result: { type: "article", title: "Заголовок", input_message_content: { message_text: "Текст" } } });
			await call(f, `W.shareMessage('${prepared.result.id}', done)`);
			await t.dialog().getByText("Заголовок").waitFor(); await t.press("Отправить");
			// оплата: бот отклоняет, потом принимает
			for (const [payload, status] of [["bad", "failed"], ["good", "paid"]]) {
				const link = await api("createInvoiceLink", { title: "Товар", description: "Описание", payload, currency: "XTR", prices: [{ label: "x", amount: 5 }] });
				await call(f, `W.openInvoice('${link.result}', done)`);
				await t.dialog().getByText("5 ⭐").waitFor(); await t.press("Оплачен (paid)");
				assert.equal(await result(f), status);
			}
			assert.equal((await waitFor(u => u.message?.successful_payment)).message.successful_payment.total_amount, 5);
			// answerWebAppQuery закрывает приложение и не уходит в Telegram
			const query_id = await f.evaluate(() => Telegram.WebApp.initDataUnsafe.query_id);
			assert.equal((await api("answerWebAppQuery", { web_app_query_id: query_id, result: { type: "article", input_message_content: { message_text: "Заказ" } } })).ok, true);
			await t.page.locator("iframe").waitFor({ state: "detached" });
			assert.equal(upstreamCalls.some(c => /^answer/.test(c.method)), false);
			// sendData
			await t.page.getByRole("tab", { name: "Запуск" }).click();
			await t.page.getByLabel("Откуда открыто").selectOption("keyboard");
			await t.page.getByRole("button", { name: "Перезапустить", exact: true }).click();
			f = await t.app();
			await f.evaluate(() => Telegram.WebApp.sendData("payload"));
			assert.equal((await waitFor(u => u.message?.web_app_data)).message.web_app_data.data, "payload");
			// номера растут, настоящее обновление пришло один раз и подтверждено
			assert.deepEqual(updates.map(u => u.update_id), [...new Set(updates.map(u => u.update_id))].sort((a, b) => a - b));
			assert.equal(updates.filter(u => u.message?.text === "настоящее").length, 1);
			assert.equal(realUpdates.length, 0);
			// сайт без заголовка до эмулятора не достучится
			assert.equal((await fetch(`${url}/emulator/connect`)).status, 403);
			return t;
		} finally {
			stop = true; child.kill(); await polling;
		}
	},
	async "доставка на webhook"() {
		const t = await open("webhook", "/", { botToken: TOKEN, delivery: "webhook", webhookUrl: `${origin}/hook`, webhookSecret: "s3", launchMode: "keyboard" });
		await (await t.app()).evaluate(() => Telegram.WebApp.sendData("w"));
		await t.page.getByText("Бот получил web_app_data: w").waitFor();
		assert.equal(seen.hook.secret, "s3"); assert.equal(seen.hook.body.message.web_app_data.data, "w");
		return t;
	},
	async "@tma.js/bridge на iOS"() { return tmaTest("ios", "iphone14"); },
	async "@tma.js/bridge в Telegram Web"() { return tmaTest("weba", "weba"); },
	async "имя бота на языке пользователя"() {
		const t = await open("botname");
		const names = { ru: "Моё радио", en: "My Radio", pt: "Minha rádio" };
		await t.page.route("https://api.telegram.org/**", route => {
			const method = route.request().url().split("/").pop(), { language_code } = route.request().postDataJSON();
			const result = { getMe: { id: 123456, first_name: "Radio", username: "live_bot" }, getWebhookInfo: { url: "" }, getMyName: { name: language_code ? names[language_code] ?? "" : "Radio" } }[method];
			return route.fulfill({ json: { ok: true, result } });
		});
		const tab = name => t.page.getByRole("tab", { name }).click();
		const title = name => t.page.getByTestId("device").locator("b").first().filter({ hasText: new RegExp(`^${name}$`) }).waitFor();
		const speak = async lang => { await tab("Устройство"); await t.page.getByLabel("Язык системы").selectOption(lang); };
		await tab("Бот"); await t.page.getByLabel("Токен").fill(TOKEN); await title("Моё радио");
		// Язык меняют на другой вкладке
		await speak("en-US"); await title("My Radio");
		await speak("pt-BR"); await title("Minha rádio");
		await speak("de-DE"); await title("Radio"); // своего имени нет, остаётся общее
		// Вписанное руками не меняется, пока данные бота не обновят
		await tab("Бот"); await t.page.getByLabel("Название").fill("HELLO WORLD");
		await speak("en-US"); await t.page.waitForTimeout(600); await title("HELLO WORLD");
		await tab("Бот"); await t.page.getByRole("button", { name: "Обновить данные бота" }).click(); await title("My Radio");
		return t;
	},
	async "viewport, полный экран, safe area"() {
		const t = await open("viewport");
		const f = await t.app();
		const get = () => f.evaluate(() => ({ e: Telegram.WebApp.isExpanded, h: Telegram.WebApp.viewportHeight, s: Telegram.WebApp.viewportStableHeight, inner: innerHeight, safe: { ...Telegram.WebApp.safeAreaInset }, content: { ...Telegram.WebApp.contentSafeAreaInset }, full: Telegram.WebApp.isFullscreen }));
		await f.waitForFunction(() => Telegram.WebApp.isExpanded === false);
		const a = await get(); assert.ok(a.h < a.inner); assert.equal(a.safe.bottom, 34);
		await f.evaluate(() => Telegram.WebApp.expand());
		await f.waitForFunction(() => Telegram.WebApp.isExpanded && Telegram.WebApp.viewportStableHeight === innerHeight);
		assert.equal((await get()).inner, 874 - 62 - 56);
		await f.evaluate(() => { Telegram.WebApp.MainButton.setText("Купить").show(); });
		await f.waitForFunction(() => Telegram.WebApp.viewportStableHeight === 874 - 62 - 56 - 100 && Telegram.WebApp.safeAreaInset.bottom === 0);
		await f.evaluate(() => { Telegram.WebApp.MainButton.hide(); Telegram.WebApp.requestFullscreen(); });
		await f.waitForFunction(() => Telegram.WebApp.isFullscreen && Telegram.WebApp.viewportStableHeight === 874);
		const b = await get(); assert.equal(b.safe.top, 62); assert.equal(b.content.top, 46);
		assert.equal(await run(f, "W.onEvent('fullscreenFailed', e => done(e.error)); W.requestFullscreen()"), "ALREADY_FULLSCREEN");
		await call(f, "W.onEvent('fullscreenChanged', () => done(W.isFullscreen))");
		await t.page.getByRole("button", { name: "Выйти из полного экрана" }).click();
		assert.equal(await result(f), false);
		// перетаскивание шапки вниз сворачивает до половины
		const head = await t.page.getByTestId("device").locator("b").first().boundingBox();
		await t.page.mouse.move(head.x + 30, head.y + 5); await t.page.mouse.down(); await t.page.waitForTimeout(100);
		await t.page.mouse.move(head.x + 30, head.y + 200, { steps: 4 }); await t.page.mouse.move(head.x + 30, head.y + 300); await t.page.mouse.up();
		// Последнее событие сворачивания приходит позже, его нельзя принять за поворот
		await f.waitForFunction(() => !Telegram.WebApp.isExpanded && Telegram.WebApp.viewportStableHeight === Telegram.WebApp.viewportHeight);
		await call(f, "W.onEvent('viewportChanged', e => e.isStateStable && done(innerWidth))");
		await t.page.getByRole("button", { name: "Повернуть" }).click();
		assert.equal(await result(f), 874);
		return t;
	},
	async "полоса с часами: на Android цвета шапки, на iPhone чёрная"() {
		let t;
		for (const [device, platform, color, clock] of [["pixel8", "android", "rgb(255, 0, 0)", null], ["iphone16pro", "ios", "rgb(0, 0, 0)", "rgb(255, 255, 255)"]]) {
			t = await open(`top-${platform}`, "/", { device, platform, scheme: "light", autoScheme: false, startMode: "compact" });
			const f = await t.app(), top = t.page.getByTestId("top"), time = t.page.getByText("9:41", { exact: true });
			const css = (el, name) => el.evaluate((e, n) => getComputedStyle(e)[n], name);
			const until = async (get, value, what) => { for (let i = 0; i < 40; i++) { if (await get() === value) return; await t.page.waitForTimeout(50); } assert.equal(await get(), value, `${platform}: ${what}`); };
			await f.waitForFunction(() => window.Telegram?.WebApp.isExpanded === false);
			await until(() => css(top, "opacity"), "0", "в половину экрана виден чат"); await until(() => css(time, "color"), "rgb(255, 255, 255)", "часы над чатом");
			await f.evaluate(() => { Telegram.WebApp.setHeaderColor("#ffffff"); Telegram.WebApp.expand(); });
			await until(() => css(top, "opacity"), "1", "развёрнуто"); await until(() => css(time, "color"), clock ?? "rgb(0, 0, 0)", "часы над белой шапкой");
			await f.evaluate(() => Telegram.WebApp.setHeaderColor("#ff0000"));
			await until(() => css(top, "backgroundColor"), color, "цвет полосы");
			await f.evaluate(() => Telegram.WebApp.requestFullscreen());
			await until(() => css(top, "opacity"), "0", "полный экран");
			if (!clock) { assert.deepEqual(t.errors, []); await t.page.close(); }
		}
		return t;
	},
	async "имя из шапки приложения в заголовке вкладки"() {
		const t = await open("title", "/", { botName: "Корзина" });
		await t.app();
		const until = value => t.page.waitForFunction(v => document.title === v, value).catch(async () => assert.equal(await t.page.title(), value));
		await until("Корзина — Mini App Emulator");
		// Имя сменили в настройках: шапка и вкладка меняются вместе
		await t.page.evaluate(() => window.telegramEmulator.host.setSettings({ botName: "Оплата" }));
		await until("Оплата — Mini App Emulator");
		assert.equal(await t.page.getByTestId("device").locator("b").first().textContent(), "Оплата");
		const empty = await ctx.newPage(); await empty.goto(base); await empty.getByLabel("Адрес приложения").waitFor();
		assert.equal(await empty.title(), "Mini App Emulator");
		await empty.close();
		return t;
	},
	async "между часами и шапкой Android нет светлой линии при любом размере окна"() {
		const t = await open("seam", "/", { device: "pixel8", platform: "android", scheme: "light", autoScheme: false, startMode: "expanded" });
		const f = await t.app(), top = t.page.getByTestId("top");
		await f.waitForFunction(() => window.Telegram?.WebApp);
		await f.evaluate(() => { Telegram.WebApp.setHeaderColor("#5074a4"); Telegram.WebApp.setBackgroundColor("#ffffff"); });
		await t.page.waitForTimeout(600);
		const bad = {};
		// Телефон уменьшается под окно, и край шапки попадает на дробный пиксель
		for (let height = 700; height < 710; height++) {
			await t.page.setViewportSize({ width: 1280, height });
			await t.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
			const b = await top.boundingBox();
			const png = await t.page.screenshot({ clip: { x: Math.round(b.x + b.width * .3), y: Math.round(b.y + b.height - 15), width: 2, height: 22 } });
			const colors = await t.page.evaluate(async data => {
				const img = await createImageBitmap(await (await fetch("data:image/png;base64," + data)).blob());
				const c = new OffscreenCanvas(img.width, img.height).getContext("2d");
				c.drawImage(img, 0, 0);
				const { data: d } = c.getImageData(0, 0, 1, img.height);
				return [...new Set(Array.from({ length: img.height }, (_, i) => d.slice(i * 4, i * 4 + 3).join()))];
			}, png.toString("base64"));
			// Единица-две это округление при сглаживании, линия даёт десятки
			if (colors.some(c => c.split(",").some((v, i) => Math.abs(v - [80, 116, 164][i]) > 3))) bad[height] = colors;
		}
		assert.deepEqual(bad, {}, "высота окна: цвета на стыке");
		return t;
	},
	async "подпись под именем бота только на iPhone"() {
		let t;
		for (const [device, platform, count] of [["pixel8", "android", 0], ["iphone16pro", "ios", 1]]) {
			t = await open(`subtitle-${platform}`, "/", { device, platform, scheme: "light", autoScheme: false, botName: "Очень длинное имя бота, которое никак не помещается в одну строку" });
			const f = await t.app(), dev = t.page.getByTestId("device"), sub = dev.getByText("мини-приложение", { exact: true }), name = dev.locator("b").first();
			await f.waitForFunction(() => window.Telegram?.WebApp);
			assert.equal(await sub.count(), count, platform);
			assert.ok(await name.evaluate(e => e.scrollWidth > e.clientWidth && e.clientHeight < 30), "длинное имя обрезано в одну строку");
			assert.ok(await dev.getByRole("button", { name: "Меню" }).evaluate(e => e.offsetWidth === 40), "кнопка не сжалась");
			if (!count) { await t.page.close(); continue; }
			const css = () => sub.evaluate(e => getComputedStyle(e).color);
			assert.equal(await css(), "rgb(142, 142, 147)");
			await f.evaluate(() => Telegram.WebApp.setHeaderColor("#000000"));
			for (let i = 0; i < 40 && await css() !== "rgba(255, 255, 255, 0.6)"; i++) await t.page.waitForTimeout(50);
			assert.equal(await css(), "rgba(255, 255, 255, 0.6)");
		}
		return t;
	},
	async "шрифты: Roboto на Android, Inter вместо San Francisco на iPhone, свои шрифты приложения не тронуты"() {
		let t;
		const check = async (platform, device, query, expected) => {
			if (t) await t.page.close();
			t = await open(`fonts-${platform}${query.length}`, "/fonts" + query, { device, platform });
			const f = await t.app(), cdp = await ctx.newCDPSession(f);
			await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
			const { root: doc } = await cdp.send("DOM.getDocument");
			const used = async id => {
				const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: doc.nodeId, selector: "#" + id });
				return (await cdp.send("CSS.getPlatformFontsForNode", { nodeId })).fonts.map(x => x.isCustomFont ? x.familyName : "system").join("+");
			};
			const all = async () => Object.fromEntries(await Promise.all(Object.keys(expected).map(async id => [id, await used(id)])));
			let got;
			for (let i = 0; i < 40; i++) {
				got = await all();
				if (JSON.stringify(got) === JSON.stringify(expected)) break;
				await t.page.waitForTimeout(50);
			}
			assert.deepEqual(got, expected, platform + query);
		};
		const both = font => ({ link: font, var: font, short: font, rule: font, ru: font, inline: font, button: font, own: "Inter", serif: "system", layer: "system" });
		await check("android", "pixel8", "", { ...both("Roboto"), none: "Roboto", media: "Roboto" });
		await check("android", "pixel8", "?roboto", { roboto: "Inter", none: "Roboto" });
		// На iPhone страница без своего шрифта выглядит как Times: ничего не подставляем
		await check("ios", "iphone16pro", "", { ...both("Inter"), ru: "system", none: "system", media: "system" });
		await check("weba", "pixel8", "", { ...both("system"), none: "system", media: "system" });
		return t;
	},
	async "навигация Android: полоска и три кнопки"() {
		const t = await open("navigation", "/", { device: "pixel8", platform: "android" });
		const f = await t.app();
		const nav = name => t.page.getByTestId("device").getByRole("button", { name: `Android: ${name}`, exact: true });
		const inset = (side, value) => f.waitForFunction(([s, v]) => Telegram.WebApp.safeAreaInset[s] === v, [side, value]);
		// И полоска, и кнопки занимают своё место: приложение ниже, а отступа внутри него нет
		await inset("bottom", 0);
		await f.evaluate(() => Telegram.WebApp.expand());
		await f.waitForFunction(h => innerHeight === h, 915 - 36 - 56 - 24);
		await f.evaluate(() => Telegram.WebApp.requestFullscreen());
		await inset("bottom", 24);
		await f.evaluate(() => Telegram.WebApp.exitFullscreen());
		assert.equal(await nav("назад").count(), 0);
		await t.page.getByRole("tab", { name: "Устройство" }).click();
		await t.page.getByLabel("Навигация Android").selectOption("buttons");
		await inset("bottom", 0);
		await f.waitForFunction(h => innerHeight === h, 915 - 36 - 56 - 48);
		await f.evaluate(() => Telegram.WebApp.requestFullscreen());
		await inset("bottom", 48);
		await f.waitForFunction(() => innerHeight === 915);
		await f.evaluate(() => Telegram.WebApp.exitFullscreen());
		await inset("bottom", 0);
		// «Назад» сначала закрывает окно, потом сообщает приложению, а без BackButton сворачивает его
		await call(f, "W.showConfirm('Точно?', done)");
		await t.dialog().waitFor();
		await nav("назад").click();
		assert.equal(await result(f), false);
		await call(f, "W.BackButton.show().onClick(() => done('back'))");
		await nav("назад").click();
		assert.equal(await result(f), "back");
		await call(f, "W.onEvent('deactivated', () => done(W.isActive))");
		await nav("главный экран").click();
		assert.equal(await result(f), false);
		await t.page.getByRole("button", { name: "Развернуть приложение" }).click();
		await t.page.getByRole("button", { name: "Повернуть" }).click();
		await f.waitForFunction(() => innerWidth === 915 - 36 - 48 && Telegram.WebApp.safeAreaInset.left === 0 && Telegram.WebApp.safeAreaInset.right === 0);
		await t.page.getByRole("button", { name: "Повернуть" }).click();
		await f.evaluate(() => Telegram.WebApp.BackButton.hide());
		await t.page.getByTestId("device").getByRole("button", { name: "Закрыть", exact: true }).waitFor();
		await nav("назад").click();
		await t.page.getByRole("button", { name: "Развернуть приложение" }).click();
		// Цвет полосы задаёт setBottomBarColor, значки подстраиваются
		const look = () => nav("назад").evaluate(e => [e.parentElement.style.background, e.parentElement.style.color].join());
		await f.evaluate(() => Telegram.WebApp.setBottomBarColor("#112233"));
		await t.page.waitForTimeout(100); assert.equal(await look(), "rgb(17, 34, 51),rgb(255, 255, 255)");
		await f.evaluate(() => Telegram.WebApp.setBottomBarColor("#ffffff"));
		await t.page.waitForTimeout(100); assert.equal(await look(), "rgb(255, 255, 255),rgb(0, 0, 0)");
		// У iPhone кнопок нет, даже если они выбраны для Android
		await t.page.getByRole("combobox", { name: "Устройство" }).selectOption("iphone14");
		assert.equal(await nav("назад").count(), 0);
		// Полоска iPhone подстраивается под саму страницу, даже если приложение не вызвало setBackgroundColor
		const pill = async () => {
			const png = await t.page.locator("[class*=homeIndicator]").screenshot();
			return t.page.evaluate(async bytes => {
				const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
				const c = new OffscreenCanvas(image.width, image.height).getContext("2d");
				c.drawImage(image, 0, 0);
				return c.getImageData(image.width >> 1, image.height >> 1, 1, 1).data[0];
			}, [...png]);
		};
		for (const [css, light] of [["#101010", true], ["#f5f5f5", false]]) {
			await f.evaluate(v => { document.documentElement.style.background = v; }, css);
			await t.page.waitForTimeout(300);
			const v = await pill();
			assert.ok(light ? v > 200 : v < 55, `полоска на ${css}: ${v}`);
		}
		return t;
	},
	async "кнопки, тема, цвета, меню"() {
		const t = await open("buttons");
		const f = await t.app();
		const dev = t.page.getByTestId("device");
		await call(f, "W.MainButton.setParams({text:'Главная', has_shine_effect:true, is_visible:true}).onClick(() => done('main'))");
		await dev.getByRole("button", { name: "Главная" }).click();
		assert.equal(await result(f), "main");
		await call(f, "W.SecondaryButton.setParams({text:'Вторая', position:'top', is_visible:true}).onClick(() => done('second'))");
		await dev.getByRole("button", { name: "Вторая" }).click();
		assert.equal(await result(f), "second");
		await f.evaluate(() => Telegram.WebApp.MainButton.showProgress());
		await dev.getByLabel("Загрузка").waitFor();
		await call(f, "W.BackButton.show().onClick(() => done('back'))");
		await dev.getByRole("button", { name: "Назад" }).click();
		assert.equal(await result(f), "back");
		await call(f, "W.SettingsButton.show().onClick(() => done('settings'))");
		await dev.getByRole("button", { name: "Меню" }).click();
		await t.page.getByRole("menuitem", { name: "Настройки" }).click();
		assert.equal(await result(f), "settings");
		await f.evaluate(() => Telegram.WebApp.setHeaderColor("#ff0000"));
		await t.page.waitForFunction(() => [...document.querySelectorAll("[data-testid=device] div")].some(e => e.style.background === "rgb(255, 0, 0)"));
		await call(f, "W.onEvent('themeChanged', () => done([W.colorScheme, W.themeParams.bg_color]))");
		await t.page.getByRole("button", { name: /^Тема:/ }).click();
		assert.deepEqual(await result(f), ["dark", "#000000"]);
		await f.evaluate(() => { for (const x of ["light", "heavy"]) Telegram.WebApp.HapticFeedback.impactOccurred(x); });
		await dev.getByText("impact: heavy").waitFor();
		await call(f, "W.onEvent('deactivated', () => done(W.isActive))");
		await dev.getByRole("button", { name: "Меню" }).click();
		await t.page.getByRole("menuitem", { name: "Свернуть" }).click();
		assert.equal(await result(f), false);
		await call(f, "W.onEvent('activated', () => done(W.isActive))");
		await dev.getByRole("button", { name: "Развернуть приложение" }).click();
		assert.equal(await result(f), true);
		return t;
	},
	async "окна и запросы"() {
		const t = await open("dialogs", "/", { launchMode: "attachment" });
		const f = await t.app();
		const step = async (body, button, expected) => { await call(f, body); await t.press(button); assert.deepEqual(await result(f), expected, body); };
		await step("W.showConfirm('Точно?', done)", "OK", true);
		await step("W.showConfirm('Точно?', done)", "Отмена", false);
		await step("W.showPopup({message:'m', buttons:[{id:'del',type:'destructive',text:'Удалить'}]}, done)", "Удалить", "del");
		await step("W.showAlert('m', () => done('ok'))", "Закрыть", "ok");
		await step("W.openInvoice('https://t.me/$abc', done)", "Оплачен (paid)", "paid");
		await step("W.openInvoice('https://t.me/invoice/abc', done)", "Ошибка (failed)", "failed");
		await step("W.requestWriteAccess(done)", "Отклонить", false);
		await step("W.requestWriteAccess(done)", "Разрешить", true);
		assert.equal(await run(f, "W.requestWriteAccess(done)"), true);
		await step("W.requestContact(ok => done(ok))", "Отклонить", false);
		await step("W.requestContact((ok, r) => done([ok, r.responseUnsafe.contact.phone_number]))", "Поделиться", [true, "79991234567"]);
		await step("W.requestEmojiStatusAccess(done)", "Разрешить", true);
		await step("W.setEmojiStatus('5368324170671202286', {}, done)", "Установить", true);
		assert.equal(await run(f, "W.setEmojiStatus('bad', {}, done)"), false);
		await step("W.shareMessage('m1', done)", "Отправить", true);
		await step("W.shareMessage('m1', done)", "Отклонить", false);
		await step("W.downloadFile({url:'https://localhost/a.txt', file_name:'a.txt'}, done)", "Отклонить", false);
		assert.equal(await run(f, "W.checkHomeScreenStatus(done)"), "missed");
		await step("W.onEvent('homeScreenAdded', () => done(1)); W.addToHomeScreen()", "Добавить", 1);
		assert.equal(await run(f, "W.checkHomeScreenStatus(done)"), "added");
		await step("W.requestChat('r1', done)", "Отправить", true);
		await step("W.requestChat('r1', done)", "Отклонить", false);
		await step("W.MainButton.setParams({text:'Далее', icon_custom_emoji_id:'5368324170671202286', is_visible:true}); W.showAlert('x', () => done(1))", "Закрыть", 1);
		await t.page.getByTitle("Эмодзи 5368324170671202286").waitFor();
		await f.evaluate(() => Telegram.WebApp.MainButton.hide());
		await f.evaluate(() => Telegram.WebApp.shareToStory("/i.png", { text: "Привет" }));
		await t.dialog().getByText("Привет").waitFor(); await t.press("Опубликовать");
		// QR: приложение закрывает сканер, вернув true
		await call(f, "W.showScanQrPopup({text:'Наведите'}, d => { done(d); return true; })");
		await t.dialog().getByRole("textbox").fill("qr-data"); await t.press("Считать код");
		assert.equal(await result(f), "qr-data");
		await t.dialog().waitFor({ state: "detached" });
		await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
		await t.page.evaluate(() => navigator.clipboard.writeText("из буфера"));
		assert.equal(await run(f, "W.readTextFromClipboard(done)"), null, "без касания буфер недоступен");
		await f.locator("h1").click();
		assert.equal(await run(f, "W.readTextFromClipboard(done)"), "из буфера");
		// закрытие с подтверждением
		await f.evaluate(() => Telegram.WebApp.enableClosingConfirmation());
		await t.page.getByTestId("device").getByRole("button", { name: "Закрыть", exact: true }).click();
		await t.press("Отмена"); assert.equal(await t.page.locator("iframe").count(), 1);
		await f.evaluate(() => Telegram.WebApp.sendData("payload"));
		await t.page.getByText("sendData работает только").first().waitFor();
		assert.equal(await t.page.locator("iframe").count(), 1);
		// ошибки из документации
		await call(f, "W.onEvent('shareMessageFailed', e => done(e.error)); W.shareMessage('m1')");
		await t.dialog().getByLabel("Вернуть ошибку").selectOption("MESSAGE_EXPIRED");
		assert.equal(await result(f), "MESSAGE_EXPIRED");
		await t.page.getByTestId("device").getByRole("button", { name: "Закрыть", exact: true }).click(); await t.press("Закрыть");
		assert.equal(await t.page.locator("iframe").count(), 0);
		await t.page.getByRole("button", { name: "Открыть Test Bot" }).click();
		assert.equal(await (await t.app()).evaluate(() => Telegram.WebApp.initDataUnsafe.user.allows_write_to_pm), true);
		return t;
	},
	async "хранилища"() {
		const t = await open("storage", "/", {}, { secureBackup: { old: "секрет" } });
		let f = await t.app();
		assert.equal(await run(f, "W.CloudStorage.setItem('k','v', (e,r) => done(r))"), true);
		assert.deepEqual(await run(f, "W.CloudStorage.getItems(['k','no'], (e,r) => done(r))"), { k: "v", no: "" });
		assert.deepEqual(await run(f, "W.CloudStorage.getKeys((e,r) => done(r))"), ["k"]);
		assert.equal(await run(f, "W.DeviceStorage.setItem('d','1', (e,r) => done(r))"), true);
		assert.equal(await run(f, "W.DeviceStorage.getItem('none', (e,r) => done(r))"), null);
		assert.equal(await run(f, "W.SecureStorage.setItem('s','2', (e,r) => done(r))"), true);
		assert.deepEqual(await run(f, "W.SecureStorage.getItem('old', (e,r,c) => done([e,r,c]))"), [null, null, true]);
		await call(f, "W.SecureStorage.restoreItem('old', (e,r) => done(r))"); await t.press("Восстановить");
		assert.equal(await result(f), "секрет");
		await t.page.reload(); f = await t.app();
		assert.equal(await run(f, "W.CloudStorage.getItem('k', (e,r) => done(r))"), "v");
		assert.equal(await run(f, "W.DeviceStorage.getItem('d', (e,r) => done(r))"), "1");
		assert.equal(await run(f, "W.CloudStorage.removeItem('k', (e,r) => done(r))"), true);
		assert.equal(await run(f, "W.DeviceStorage.clear((e,r) => done(r))"), true);
		return t;
	},
	async "датчики, геопозиция, биометрия"() {
		const t = await open("sensors");
		const f = await t.app();
		for (const [name, read] of [["Accelerometer", "y"], ["Gyroscope", "x"], ["DeviceOrientation", "beta"]]) {
			assert.equal(await run(f, `W.${name}.start({refresh_rate:50}, done)`), true);
			await f.waitForFunction(([n, r]) => typeof Telegram.WebApp[n][r] === "number", [name, read]);
		}
		assert.ok(Math.abs(await f.evaluate(() => Telegram.WebApp.DeviceOrientation.beta) - Math.PI / 4) < 1e-6);
		assert.ok(Math.abs(await f.evaluate(() => Telegram.WebApp.Accelerometer.y) - 9.81 * Math.SQRT1_2) < 1e-6);
		for (const n of ["Accelerometer", "Gyroscope", "DeviceOrientation"]) assert.equal(await run(f, `W.${n}.stop(done)`), true);
		await run(f, "W.LocationManager.init(() => done(1))");
		await call(f, "W.LocationManager.getLocation(l => done(l.latitude))"); await t.press("Разрешить");
		assert.equal(await result(f), 55.7558);
		await run(f, "W.BiometricManager.init(() => done(1))");
		await call(f, "W.BiometricManager.requestAccess({reason:'r'}, done)"); await t.press("Разрешить");
		assert.equal(await result(f), true);
		assert.equal(await run(f, "W.BiometricManager.updateBiometricToken('tok', done)"), true);
		await call(f, "W.BiometricManager.authenticate({}, (ok, tok) => done([ok, tok]))"); await t.press("Распознано");
		assert.deepEqual(await result(f), [true, "tok"]);
		return t;
	},
	async "старая версия и чужой домен"() {
		const t = await open("old", "/", { version: "6.1" });
		let f = await t.app();
		assert.equal(await f.evaluate(() => Telegram.WebApp.version), "6.1");
		await f.evaluate(() => Telegram.WebView.postEvent("web_app_open_popup", false, { message: "x" }));
		await t.page.getByText("web_app_open_popup появился в версии 6.2", { exact: false }).first().waitFor();
		assert.equal(await t.dialog().count(), 0);
		await f.evaluate(u => { location.href = u; }, `${origin}/other`);
		await t.page.locator("[data-type=web_app_request_theme]").filter({ hasText: "заблокировано" }).waitFor();
		return t;
	},
	async "Telegram Web, перезагрузка внутри, приложение без SDK"() {
		const t = await open("web", "/", { device: "weba", platform: "weba" });
		const f = await t.app();
		assert.equal(await f.evaluate(() => "TelegramWebviewProxy" in window), false);
		assert.equal(await f.evaluate(() => Telegram.WebView.isIframe), true);
		assert.equal(await run(f, "W.CloudStorage.setItem('a','b', (e,r) => done(r))"), true);
		await f.evaluate(() => { history.replaceState(null, "", "/inner"); location.reload(); });
		await f.waitForFunction(() => window.Telegram?.WebApp.initDataUnsafe.user?.id === 99281932 && location.pathname === "/inner");
		const n = await open("none", "/none");
		await n.page.getByText("SDK молчит").waitFor();
		return { page: t.page, errors: [...t.errors, ...n.errors] };
	},
	async "кнопка расширения включает и выключает эмулятор"() {
		const page = await ctx.newPage();
		const url = `${origin.replace("localhost", "toggle.localhost")}/strict`;
		await page.goto(url);
		const click = () => worker.evaluate(async () => {
			const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
			chrome.action.onClicked.dispatch(tab);
		});
		const rules = () => worker.evaluate(async () => (await chrome.declarativeNetRequest.getSessionRules()).length);
		await click(); await page.waitForURL(u => u.href.startsWith(base));
		await page.frameLocator("iframe").locator("h1").waitFor();
		assert.equal(await rules(), 3);
		await click(); await page.waitForURL(url);
		await page.waitForTimeout(300);
		assert.equal(await rules(), 0);
		return { errors: [] };
	},
	async "консоль: логи, команды, подсказки, $emit"() {
		const t = await open("console");
		const f = await t.app();
		const input = t.page.getByLabel("Команда"), lines = dir => t.page.locator(`[data-dir=${dir}]`);
		const type = async code => { await input.fill(code); await input.press("Escape"); await input.press("Enter"); };
		const answer = async (code, expected) => {
			const n = await lines("res").count();
			await type(code);
			await lines("res").nth(n).waitFor();
			const text = await lines("res").nth(n).locator("> div").innerText();
			assert.ok(typeof expected === "string" ? text === expected : expected.test(text), `${code} → ${text}`);
		};
		await answer("1 + 1", "2");
		await answer("'a'", '"a"');
		await answer("{a: 1}", "{a: 1}");
		await answer("const x = 5", "undefined");
		await answer("x * 2", "10");
		await answer("const y = await Promise.resolve(7)", "7");
		await answer("y", "7");
		await answer("nope", /ReferenceError: nope is not defined/);
		await answer("Telegram.WebApp.platform", '"ios"');
		await answer("[1, [2]]", "(2) [1, Array(1)]");
		await answer("const loop = {}; loop.self = loop; loop", /^\{self: /);
		// Объект раскрывается
		await answer("({deep: {key: 'значение'}})", "{deep: {…}}");
		await lines("res").last().locator("summary").first().click();
		await lines("res").last().locator("summary").nth(1).click();
		await lines("res").last().getByText('"значение"', { exact: true }).waitFor();
		// Команда меняет приложение, а её событие видно в той же ленте
		await type("Telegram.WebApp.MainButton.setText('Из консоли').show()");
		await t.page.getByTestId("device").getByRole("button", { name: "Из консоли" }).waitFor();
		await t.page.locator("[data-type=web_app_setup_main_button]").first().waitFor();
		await call(f, "Telegram.WebView.onEvent('my_event', (_, d) => done(d))");
		await type("$emit('my_event', {a: 1})");
		assert.deepEqual(await result(f), { a: 1 });
		assert.equal(await f.evaluate(() => "$emit" in window), false);
		// Логи и ошибки приложения; геттеры чужих объектов не вызываются
		await f.evaluate(() => {
			window.touched = 0;
			console.log("привет %s", "мир", { get secret() { window.touched++; return 1; } });
			console.warn("осторожно");
			for (let i = 0; i < 3; i++) console.log("повтор");
			setTimeout(() => { throw new Error("сломалось"); });
			Promise.reject(new Error("отказ"));
		});
		await lines("log").getByText("привет мир").waitFor();
		await lines("log").filter({ hasText: "повтор" }).getByText("×3").waitFor();
		await t.page.locator("[data-dir=log][data-level=error]").getByText(/сломалось/).waitFor();
		await t.page.locator("[data-dir=log][data-level=error]").getByText(/отказ/).first().waitFor();
		assert.equal(await f.evaluate(() => window.touched), 0);
		assert.equal(await lines("log").filter({ hasText: "[Telegram.WebView]" }).count(), 0);
		// Фильтры
		await t.page.getByRole("button", { name: "Ошибки" }).click();
		assert.equal(await lines("in").count(), 0); await lines("log").getByText("осторожно").waitFor();
		await t.page.getByRole("button", { name: "Все", exact: true }).click();
		// Примеры из документации вставляются в строку и работают
		await t.page.getByRole("button", { name: 'Telegram.WebApp.showAlert("Hello")' }).click();
		await input.press("Enter"); await t.dialog().getByText("Hello").waitFor(); await t.press("Закрыть");
		// Подсказки и история
		await input.fill(""); await input.pressSequentially("Telegram.WebApp.MainB");
		await t.page.getByRole("option", { name: "MainButton" }).waitFor();
		await input.press("Tab");
		assert.equal(await input.inputValue(), "Telegram.WebApp.MainButton");
		// Краткая справка: в списке и внутри скобок
		await input.fill(""); await input.pressSequentially("Telegram.WebApp.showA");
		await t.page.getByRole("option", { name: "showAlert" }).getByText("Показывает сообщение с кнопкой закрытия").waitFor();
		await input.pressSequentially("lert(");
		await t.page.getByRole("note").getByText("(message, callback?)").waitFor();
		await input.fill("Telegram.WebApp.SecondaryButton.setT"); await t.page.getByRole("option", { name: "setText" }).getByText("Меняет текст кнопки").waitFor();
		await input.fill("document.quer"); await t.page.getByRole("option", { name: "querySelector", exact: true }).waitFor();
		assert.equal(await t.page.getByRole("option").locator("span").count(), 0);
		await input.fill(""); await input.press("ArrowUp");
		assert.equal(await input.inputValue(), 'Telegram.WebApp.showAlert("Hello")');
		// Сайт с CSP: логи видны, а про команды сказано прямо
		const c = await open("console-csp", "/csp");
		const g = await c.app();
		await g.evaluate(() => console.log("лог при CSP"));
		await c.page.locator("[data-dir=log]").getByText("лог при CSP").waitFor();
		await c.page.getByLabel("Команда").fill("1 + 1"); await c.page.getByLabel("Команда").press("Enter");
		await c.page.locator("[data-dir=res]").getByText(/Сайт запрещает/).waitFor();
		// Эти две ошибки приложение бросило нарочно
		return { errors: [...t.errors, ...c.errors].filter(e => !["сломалось", "отказ"].includes(e)) };
	},
	async "английский интерфейс, если Chrome не на русском"() {
		const dir = mkdtempSync(path.join(tmpdir(), "tg-emulator-en-"));
		const en = await chromium.launchPersistentContext(dir, {
			...(executablePath ? { executablePath } : { channel: "chromium" }),
			headless: true, viewport: { width: 1280, height: 1000 }, env: { ...process.env, LANGUAGE: "de" },
			args: ["--lang=de", `--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
		});
		try {
			const sw = en.serviceWorkers()[0] ?? await en.waitForEvent("serviceworker");
			assert.match(await sw.evaluate(() => chrome.runtime.getManifest().description), /^Run and debug/);
			const page = await en.newPage(), errors = [];
			page.on("pageerror", e => errors.push(e.message));
			await page.goto(`${sw.url().replace("background.js", "emulator.html")}?url=${encodeURIComponent(origin)}`);
			const f = await (await page.waitForSelector("iframe")).contentFrame();
			await f.waitForFunction(() => window.Telegram?.WebApp);
			assert.equal(await f.evaluate(() => Telegram.WebApp.initDataUnsafe.user.language_code), "en");
			await f.evaluate(() => { Telegram.WebApp.requestContact(); });
			await page.getByRole("dialog").getByText("Share your phone number?").waitFor();
			for (const tab of await page.getByRole("tab").all()) {
				await tab.click();
				const left = await page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll("*")].flatMap(e => ["title", "placeholder", "aria-label"].map(a => e.getAttribute(a) ?? ""))].join("\n").match(/.*[а-яё].*/gi));
				assert.equal(left, null, `вкладка ${await tab.innerText()}`);
			}
			return { errors };
		} finally {
			await en.close();
			rmSync(dir, { recursive: true, force: true });
		}
	},
	async "корпуса устройств: у каждого свой, отключаются, экран не меняется"() {
		const t = await open("frame");
		await t.app();
		await t.page.getByRole("tab", { name: "Устройство" }).click();
		const device = t.page.getByRole("combobox", { name: "Устройство" }), frame = t.page.getByTestId("frame"), screen = t.page.getByTestId("device");
		const box = async l => { const b = await l.boundingBox(); return { x: b.x, y: b.y, r: b.x + b.width, b: b.y + b.height }; };
		const size = () => screen.evaluate(e => [e.clientWidth, e.clientHeight].join());
		const inside = async name => {
			const [f, s] = [await box(frame), await box(screen)];
			assert.ok(s.x > f.x && s.y > f.y && s.r < f.r && s.b < f.b, `${name}: экран внутри корпуса`);
		};
		const seen = new Set();
		for (const id of await device.locator("option").evaluateAll(o => o.map(e => e.value))) {
			await device.selectOption(id);
			await inside(id);
			seen.add(await frame.innerHTML());
		}
		assert.equal(seen.size, 11);
		await device.selectOption("galaxya34"); await t.page.getByRole("button", { name: "Перезапустить: настройки изменены" }).click();
		await t.page.getByRole("button", { name: "Перезапустить", exact: true }).waitFor(); await t.page.waitForTimeout(300);
		assert.match(await (await t.app()).evaluate(() => navigator.userAgent), /Android 14; SM-A346B .*Samsung SM-A346B/);
		await device.selectOption("iphone16pro");
		const before = await size();
		await t.page.getByRole("button", { name: "Повернуть" }).click(); await inside("поворот");
		await t.page.getByRole("button", { name: "Повернуть" }).click();
		await t.page.getByLabel("Рисовать корпус устройства").uncheck();
		assert.equal(await frame.count(), 0); assert.equal(await size(), before);
		return t;
	},
	async "поворот и его блокировка"() {
		const t = await open("rotate", "/", { device: "pixel8", platform: "android" });
		const f = await t.app();
		const rotate = t.page.getByRole("button", { name: "Повернуть" }), clock = t.page.getByText("9:41", { exact: true });
		const screen = async () => { const b = await t.page.getByTestId("device").boundingBox(); return b.width > b.height ? "лёжа" : "стоя"; };
		const size = w => f.waitForFunction(v => innerWidth === v, w);
		await size(412);
		// Android: часы сверху и в альбомной ориентации
		await rotate.click(); await size(915 - 36); assert.equal(await screen(), "лёжа");
		const [c, d] = [await clock.boundingBox(), await t.page.getByTestId("device").boundingBox()];
		assert.ok(c.y - d.y < 24 && c.width > c.height, "часы сверху");
		await rotate.click(); await size(412);
		// Блокировка в шторке: телефон лежит, интерфейс нет; после снятия догоняет
		await t.page.getByRole("tab", { name: "Устройство" }).click();
		const lock = t.page.getByLabel(/^Блокировка поворота/);
		await lock.check(); await rotate.click();
		assert.equal(await screen(), "лёжа"); assert.equal(await f.evaluate(() => innerWidth), 412);
		await lock.uncheck(); await size(915 - 36); assert.equal(await screen(), "лёжа");
		await rotate.click(); await size(412);
		// Блокировка из приложения
		await f.evaluate(() => Telegram.WebApp.lockOrientation());
		await t.page.waitForTimeout(100); await rotate.click();
		assert.equal(await screen(), "лёжа"); assert.equal(await f.evaluate(() => innerWidth), 412);
		// Нажатия попадают в приложение, даже когда телефон лежит боком
		await f.evaluate(() => { window.hits = 0; document.querySelector("h1").onclick = () => window.hits++; });
		const h1 = await f.evaluate(() => { const b = document.querySelector("h1").getBoundingClientRect(); return { x: b.x + 20, y: b.y + b.height / 2 }; });
		// Playwright не учитывает поворот фрейма, поэтому точку считаем сами
		const at = await t.page.locator("iframe").evaluate(e => { const b = e.getBoundingClientRect(); return { left: b.left, bottom: b.bottom, scale: b.height / 412 }; });
		// Сразу после поворота Chromium ещё направляет клики по старому положению фрейма, поэтому первый может пропасть
		for (let i = 0; i < 5 && !await f.evaluate(() => window.hits); i++) {
			await t.page.mouse.click(at.left + h1.y * at.scale, at.bottom - h1.x * at.scale);
			await t.page.waitForTimeout(300);
		}
		assert.equal(await f.evaluate(() => window.hits), 1);
		await f.evaluate(() => Telegram.WebApp.unlockOrientation()); await size(915 - 36);
		return t;
	},
	async "ссылки только после касания"() {
		for (const [name, settings] of [["ios", {}], ["android", { device: "pixel8", platform: "android" }]]) {
			const t = await open(`tap-${name}`, "/", settings);
			const f = await t.app();
			const link = n => f.evaluate(u => Telegram.WebApp.openLink(u), `${origin}/none?${name}${n}`);
			const opened = n => ctx.pages().some(p => p.url().endsWith(`?${name}${n}`));
			await link(1);
			await t.page.locator("[data-type=ignored]").first().waitFor();
			assert.equal(opened(1), false);
			// Одно касание — одна ссылка
			const click = async (target, n) => {
				await target.click();
				const [tab] = await Promise.all([ctx.waitForEvent("page"), link(n)]);
				await tab.waitForURL(`**/none?${name}${n}`); await tab.close();
			};
			await click(f.locator("h1"), 2);
			await link(3); await t.page.locator("[data-type=ignored]").nth(1).waitFor();
			assert.equal(opened(3), false);
			// Кнопка Telegram тоже считается касанием
			await f.evaluate(() => Telegram.WebApp.MainButton.setText("Дальше").show());
			await click(t.page.getByRole("button", { name: "Дальше" }), 4);
			// Скачивание без касания блокирует только Android
			const ignored = await t.page.locator("[data-type=ignored]").count();
			await f.evaluate(o => Telegram.WebApp.downloadFile({ url: o + "/i.png", file_name: "i.png" }), "https://example.com");
			if (name === "android") await t.page.locator("[data-type=ignored]").nth(ignored).waitFor();
			else await t.dialog().waitFor();
			if (name === "android") return t;
			assert.deepEqual(t.errors, []); await t.page.close();
		}
	},
	async "Serverless: заданные ответы"() {
		const t = await open("serverless", "/", { serverless: [{ name: "getProfile", ok: true, text: '{"coins": 5}' }, { name: "buy", ok: false, text: '{"error_code": 402, "description": "Мало монет"}' }] });
		const f = await t.app();
		const callFn = name => f.evaluate(n => new Promise(r => Telegram.WebApp.Serverless.call(n, { a: 1 }, (e, v) => r(e ? { status: e.status, message: e.message } : v))), name);
		assert.deepEqual(await callFn("getProfile"), { coins: 5 });
		assert.deepEqual(await callFn("buy"), { status: 402, message: "Мало монет" });
		await t.page.locator("[data-type=serverless_call]").first().getByText('{"name":"getProfile","input":{"a":1}}').first().waitFor();
		// Без ответа запрос идёт на сайт, а если там пусто, эмулятор подсказывает
		assert.equal(await callFn("hello"), "hi");
		assert.equal((await callFn("missing")).status, 200);
		// Обычные запросы не трогаем, даже с похожим заголовком
		assert.equal(await f.evaluate(() => fetch("/api/hello", { headers: { Authorization: "tma x" } }).then(r => r.json()).then(r => r.result)), "hi");
		// Новый ответ действует сразу, без перезапуска
		await t.page.getByRole("tab", { name: "Данные" }).click();
		await t.page.getByLabel("Новая функция").fill("missing"); await t.page.getByLabel("Новая функция").press("Enter");
		await t.page.getByLabel("Ответ missing").fill("[1, 2]");
		assert.deepEqual(await callFn("missing"), [1, 2]);
		await t.page.getByLabel("Ответ missing").fill("[1,"); assert.equal((await callFn("missing")).status, 500);
		return t;
	},
	async "своя заставка"() {
		const t = await open("splash");
		await t.app();
		await t.page.getByRole("tab", { name: "Тема", exact: true }).click();
		await t.page.getByLabel("Иконка (SVG или PNG)").setInputFiles({ name: "i.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5"/></svg>') });
		await t.page.getByLabel(/^Фон, светлая тема/).fill("#ff8800"); await t.page.getByLabel(/^Шапка, светлая тема/).fill("#112233");
		await t.page.getByRole("button", { name: "Показать заставку" }).click();
		const splash = t.page.getByTestId("splash");
		await splash.waitFor();
		assert.equal(await splash.evaluate(e => getComputedStyle(e).backgroundColor), "rgb(255, 136, 0)");
		assert.match(await splash.locator("span").evaluate(e => getComputedStyle(e).maskImage), /^url\("data:image\/svg/);
		await splash.waitFor({ state: "detached" });
		// Без перезапуска по подсказке: новые настройки уже применены
		assert.equal(await t.page.getByRole("button", { name: /настройки изменены/ }).count(), 0);
		return t;
	},
	async "история команд после перезагрузки"() {
		const t = await open("history");
		await t.app();
		const input = t.page.getByLabel("Команда");
		for (const c of ["40 + 1", "40 + 2"]) { await input.fill(c); await input.press("Enter"); }
		await t.page.locator("[data-dir=res]").getByText("42", { exact: true }).waitFor();
		await t.page.reload(); await t.app();
		await input.press("ArrowUp"); assert.equal(await input.inputValue(), "40 + 2");
		await input.press("ArrowUp"); assert.equal(await input.inputValue(), "40 + 1");
		await input.press("ArrowDown"); await input.press("ArrowDown"); assert.equal(await input.inputValue(), "");
		return t;
	},
	async "системная тема"() {
		const t = await open("theme");
		const f = await t.app();
		const button = t.page.getByRole("button", { name: /^Тема:/ });
		const sees = async (scheme, label) => {
			await f.waitForFunction(v => Telegram.WebApp.colorScheme === v, scheme);
			assert.equal(await button.innerText(), `Тема: ${label}`);
		};
		await sees("light", "системная");
		await t.page.emulateMedia({ colorScheme: "dark" }); await sees("dark", "системная");
		await button.click(); await sees("light", "светлая");
		await button.click(); await sees("dark", "тёмная");
		// Выбранная вручную тема за системой не следует
		await t.page.emulateMedia({ colorScheme: "light" }); await t.page.waitForTimeout(200); await sees("dark", "тёмная");
		await t.page.getByRole("tab", { name: "Тема", exact: true }).click();
		await t.page.getByLabel("Схема").selectOption("system"); await sees("light", "системная");
		// CSS в приложении видит ту же тему. Подмену темы убираем: в Playwright она перекрывает тему iframe
		await t.page.emulateMedia({ colorScheme: null });
		for (const scheme of ["dark", "light"]) {
			await t.page.getByLabel("Схема").selectOption(scheme);
			await f.waitForFunction(v => matchMedia("(prefers-color-scheme: dark)").matches === (v === "dark"), scheme);
		}
		// Раньше сохранённая тёмная тема остаётся тёмной
		const saved = await open("theme-saved", "/", { scheme: "dark" });
		await (await saved.app()).waitForFunction(() => Telegram.WebApp.colorScheme === "dark");
		return t;
	},
	async "язык системы"() {
		const t = await open("lang", "/lang");
		await t.app();
		await t.page.getByRole("tab", { name: "Устройство" }).click();
		await t.page.getByRole("combobox", { name: "Язык системы" }).selectOption("de-DE");
		await t.page.getByRole("button", { name: "Перезапустить: настройки изменены" }).click();
		await t.page.getByRole("button", { name: "Перезапустить", exact: true }).waitFor();
		await t.page.waitForTimeout(300);
		const f = await t.app();
		assert.deepEqual(await f.evaluate(() => [navigator.language, navigator.languages.join(), Telegram.WebApp.initDataUnsafe.user.language_code,
			(1234.5).toLocaleString(), new Intl.NumberFormat().format(1234.5), (1234.5).toLocaleString("en-US"), new Date(0).toLocaleDateString(undefined, { month: "long", timeZone: "UTC" }),
			new Intl.DateTimeFormat() instanceof Intl.DateTimeFormat]),
		["de-DE", "de-DE,de", "de", "1.234,5", "1.234,5", "1,234.5", "Januar", true]);
		assert.equal(seen["/lang"].lang, "de-DE,de;q=0.9");
		return t;
	},
	async "языки Telegram и регионы"() {
		const t = await open("languages");
		await t.app();
		await t.page.getByRole("tab", { name: "Устройство" }).click();
		const lang = t.page.getByRole("combobox", { name: "Язык системы" }), region = t.page.getByRole("combobox", { name: "Регион" }), hint = t.page.getByText("Chrome не умеет писать даты");
		const state = () => t.page.evaluate(() => { const s = window.telegramEmulator.host.settings; return [s.lang, s.user.language_code]; });
		const values = select => select.locator("option").evaluateAll(all => all.map(o => o.value));
		// 79 языков и «как в Chrome», без повторов
		const all = await values(lang);
		assert.equal(all.length, 80); assert.equal(new Set(all).size, 80);
		assert.ok((await lang.locator("option").allTextContents()).every(name => /^[а-яё]/i.test(name)), "у всех языков есть русское название");
		assert.equal(await region.count(), 0);
		const cases = [["pt-BR", "pt-br", 0, 0], ["pt-PT", "pt-pt", 1, 0], ["zh-CN", "zh-hans", 1, 0], ["zh-TW", "zh-hant", 1, 0], ["pl-PL", "pl", 0, 0], ["be-BY", "be", 0, 1], ["en-US", "en", 1, 0]];
		for (const [value, code, regions, warns] of cases) {
			await lang.selectOption(value);
			assert.deepEqual([...await state(), await region.count(), await hint.count()], [value, code, regions, warns]);
		}
		await region.selectOption("en-GB");
		assert.deepEqual(await state(), ["en-GB", "en"]); assert.equal(await lang.inputValue(), "en-US", "язык остался английским");
		await lang.selectOption("zh-TW"); assert.deepEqual((await values(region)).sort(), ["zh-HK", "zh-MO", "zh-TW"]);
		await region.selectOption("zh-HK"); assert.deepEqual(await state(), ["zh-HK", "zh-hant"]);
		await region.selectOption("zh-TW"); await lang.selectOption("en-US"); await region.selectOption("en-GB");
		await t.page.getByRole("button", { name: "Перезапустить: настройки изменены" }).click();
		await t.page.getByRole("button", { name: "Перезапустить", exact: true }).waitFor();
		await t.page.waitForTimeout(300);
		assert.deepEqual(await (await t.app()).evaluate(() => [navigator.language, new Date(0).toLocaleDateString(undefined, { timeZone: "UTC" })]), ["en-GB", "01/01/1970"]);
		// Кривой код из теста панель не роняет
		await t.page.evaluate(() => window.telegramEmulator.host.setSettings({ lang: "en_US" }));
		await t.page.waitForTimeout(100); assert.equal(await lang.inputValue(), "en_US");
		return t;
	},
	async "плохая сеть"() {
		const t = await open("network"), f = await t.app();
		const select = t.page.getByRole("combobox", { name: "Интернет" });
		// Повторный вызов с той же сетью ждёт, пока она начнёт действовать
		const internet = { async selectOption(v) { await select.selectOption(v); await t.page.evaluate(x => window.telegramEmulator.host.setNetwork(x), v); } };
		await t.page.getByRole("tab", { name: "Устройство" }).click();
		await f.evaluate(() => {
			window.log = [];
			for (const type of ["online", "offline"]) addEventListener(type, () => log.push(type));
			window.xhr = (url, done = "loadend") => new Promise(ok => {
				const x = new XMLHttpRequest(), seen = [];
				for (const type of ["load", "error", "abort", "loadend"]) x["on" + type] = () => { seen.push(type); if (type === done) ok([seen.join(), x.status, x.readyState]); };
				x.open("GET", url); x.send(); window.lastXhr = x;
			});
			window.ws = new WebSocket(`ws://${location.host}/ws`); window.dev = new WebSocket(`ws://${location.host}/dev`, "vite-hmr");
			ws.onmessage = e => log.push("ws:" + e.data); ws.onerror = () => log.push("ws error"); ws.onclose = e => log.push(`ws close ${e.code} ${e.wasClean} ${ws.readyState}`);
			dev.onclose = () => log.push("dev close");
			return Promise.all([ws, dev].map(s => new Promise(ok => s.addEventListener("open", ok))));
		});
		const log = () => f.evaluate(() => log.splice(0));
		const said = text => f.waitForFunction(x => log.includes(x), text);
		assert.deepEqual(await f.evaluate(() => [ws instanceof WebSocket, WebSocket.OPEN, new XMLHttpRequest() instanceof XMLHttpRequest, navigator.onLine]), [true, 1, true, true]);
		await f.evaluate(() => ws.send("a")); await said("ws:a");
		assert.deepEqual(await f.evaluate(() => xhr("/ok")), ["load,loadend", 200, 4]);
		assert.equal(await f.evaluate(() => fetch(new Request("/ok", { method: "POST", body: "x" })).then(r => r.status)), 200);
		// Своя отмена приложения работает как раньше
		assert.equal(await f.evaluate(() => { const c = new AbortController(); setTimeout(() => c.abort(), 50); return fetch("/hang", { signal: c.signal }).catch(e => e.name); }), "AbortError");
		assert.deepEqual(await f.evaluate(() => { const p = xhr("/hang"); setTimeout(() => lastXhr.abort(), 50); return p; }), ["abort,loadend", 0, 4]);
		await log();

		// Пропал интернет: обрываются и начатые запросы, и соединение
		await f.evaluate(() => { window.started = [fetch("/hang").catch(e => `${e.name}: ${e.message}`), xhr("/hang")]; });
		await internet.selectOption("offline"); await said("ws close 1006 false 3");
		assert.deepEqual(await log(), ["offline", "ws error", "ws close 1006 false 3"]);
		assert.deepEqual(await f.evaluate(() => Promise.all(started)), ["TypeError: Load failed", ["error,loadend", 0, 4]]);
		assert.deepEqual(await f.evaluate(async () => [navigator.onLine, await fetch("/ok").catch(e => e.message), await xhr("/ok"), await fetch("data:,hi").then(r => r.text()),
			await new Promise(ok => { const s = new WebSocket(`ws://${location.host}/late`); s.onclose = e => ok([e.code, s.url.endsWith("/late")]); }),
			await new Promise(ok => { const i = new Image(); i.onload = () => ok("загрузилась"); i.onerror = () => ok("нет"); i.src = "/own.png?" + Math.random(); })]),
		[false, "Load failed", ["error,loadend", 0, 4], "hi", [1006, true], "нет"]);
		assert.ok(!socketsOpen.has("/ws") && !socketsOpen.has("/late") && socketsOpen.has("/dev"), "сервер тоже видит обрыв, а обновление кода живёт");
		await t.page.getByText("100%", { exact: true }).waitFor();

		await internet.selectOption("online"); await said("online"); await log();
		assert.equal(await f.evaluate(() => fetch("/ok").then(r => r.status)), 200);
		await f.evaluate(() => { window.ws = new WebSocket(`ws://${location.host}/again`); ws.onmessage = e => log.push(e.data); return new Promise(ok => { ws.onopen = ok; }); });

		// Медленно: ответы идут 2 секунды, порядок сообщений не меняется и после ускорения
		await internet.selectOption("slow");
		const times = await f.evaluate(() => { const at = performance.now(), took = p => p.then(() => performance.now() - at); return Promise.all([took(fetch("/ok")), took(xhr("/ok"))]); });
		assert.ok(times.every(ms => ms >= 1990 && ms < 4000), String(times));
		await f.evaluate(() => { ws.send("1"); ws.send("2"); }); await t.page.waitForTimeout(300); assert.deepEqual(await log(), []);
		await internet.selectOption("online"); await f.evaluate(() => ws.send("3"));
		await said("3"); assert.deepEqual(await log(), ["1", "2", "3"]);
		return t;
	},
	async "сон свёрнутого приложения"() {
		const t = await open("sleep"), f = await t.app();
		await t.page.getByRole("tab", { name: "Устройство" }).click();
		await f.evaluate(() => {
			window.log = [];
			const app = Telegram.WebApp;
			for (const type of ["activated", "deactivated", "themeChanged"]) app.onEvent(type, () => log.push(type));
			document.addEventListener("visibilitychange", () => log.push(document.visibilityState));
			window.ws = new WebSocket(`ws://${location.host}/sleep`); ws.onclose = e => log.push(`close ${e.code}`);
			window.ticks = 0; setInterval(() => ticks++, 20);
			return new Promise(ok => { ws.onopen = ok; });
		});
		const button = name => t.page.getByRole("tabpanel").or(t.page.locator("body")).first().getByRole("button", { name, exact: true }).first();
		const log = () => f.evaluate(() => log.splice(0));
		// Просто свернуть: всё работает дальше
		await button("Свернуть").click(); await f.waitForFunction(() => log.includes("deactivated"));
		const before = await f.evaluate(() => ticks); await t.page.waitForTimeout(200);
		assert.ok(await f.evaluate(() => ticks) > before); assert.equal(await f.evaluate(() => ws.readyState), 1);
		await button("Развернуть").click(); await f.waitForFunction(() => log.includes("activated")); await log();
		// Со сном: таймеры стоят, соединение оборвано, узнаёт об этом приложение после пробуждения
		await t.page.getByRole("combobox", { name: "Свёрнутое приложение" }).selectOption("cut");
		await f.evaluate(() => { window.pending = fetch("/hang").catch(() => log.push("fetch failed")); setTimeout(() => log.push("timer"), 300); window.gone = setTimeout(() => log.push("cancelled"), 300); document.addEventListener("visibilitychange", () => { if (!document.hidden) clearTimeout(gone); }); });
		await button("Свернуть").click();
		await t.page.waitForTimeout(100);
		const asleep = await f.evaluate(() => ticks);
		await t.page.evaluate(() => window.telegramEmulator.host.setTheme("dark"));
		await t.page.waitForTimeout(500);
		assert.equal(await f.evaluate(() => ticks), asleep, "таймеры стоят"); assert.ok(!socketsOpen.has("/sleep"));
		assert.deepEqual(await log(), ["deactivated", "hidden"]);
		await button("Развернуть").click(); await f.evaluate(() => pending); await t.page.waitForTimeout(150);
		const woke = await log();
		assert.deepEqual([...woke].sort(), ["activated", "close 1006", "fetch failed", "themeChanged", "timer", "visible"].sort());
		assert.equal(woke[0], "visible"); assert.ok(woke.indexOf("themeChanged") < woke.indexOf("activated"));
		assert.ok(await f.evaluate(() => ticks) > asleep, "таймеры снова идут"); assert.equal(await f.evaluate(() => fetch("/ok").then(r => r.status)), 200);
		return t;
	},
	async "сон с молчащим соединением"() {
		const t = await open("silent", "/", { sleepMinimized: true }), f = await t.app();
		await t.page.getByRole("tab", { name: "Устройство" }).click();
		const mode = t.page.getByRole("combobox", { name: "Свёрнутое приложение" });
		assert.equal(await mode.inputValue(), "cut", "галочка из 2.1.0 стала режимом");
		await mode.selectOption("silent");
		await f.evaluate(() => {
			window.log = [];
			// Как в игре: приложение отвечает серверу, а после обрыва подключается заново
			window.join = path => { const s = window.ws = new WebSocket(`ws://${location.host}${path}`); s.onmessage = e => { log.push(e.data); if (e.data === "ping") s.send("pong"); }; s.onclose = e => log.push(`close ${e.code}`); return new Promise(ok => { s.onopen = ok; }); };
			window.late = new XMLHttpRequest(); for (const type of ["readystatechange", "progress", "load", "error", "abort", "loadend"]) late.addEventListener(type, () => { if (type !== "readystatechange") log.push("xhr " + type); });
			return join("/first");
		});
		const log = () => f.evaluate(() => log.splice(0));
		const minimize = on => t.page.evaluate(v => window.telegramEmulator.host.setMinimized(v), on);
		const until = async (check, what) => { for (let i = 0; !check(); i++) { assert.ok(i < 60, what); await t.page.waitForTimeout(50); } };
		socketsOpen.get("/first")("ping"); await until(() => socketsHeard.includes("/first pong"), "бодрое приложение отвечает"); await log();
		// Ответ на запрос приходит, пока приложение спит
		await f.evaluate(() => { late.open("GET", "/late"); window.hang = fetch("/hang").catch(e => log.push("fetch " + e.message)); late.send(); });
		socketsHeard.length = 0;
		await minimize(true); await log();
		socketsOpen.get("/first")("ping"); await t.page.waitForTimeout(400);
		assert.ok(socketsOpen.has("/first"), "сервер считает приложение живым"); assert.deepEqual(socketsHeard, [], "но ответа нет");
		assert.deepEqual(await log(), []);
		// Проснулось: узнаёт об обрыве и заходит снова, а на сервере живы оба соединения
		await minimize(false); await f.waitForFunction(() => log.includes("close 1006")); await f.evaluate(() => hang);
		const woke = await log(); assert.ok(woke.includes("fetch Load failed"), String(woke)); assert.ok(!woke.includes("ping"));
		await f.evaluate(() => join("/second")); await t.page.waitForTimeout(200);
		assert.ok(socketsOpen.has("/first") && socketsOpen.has("/second"), "старое соединение ещё числится");
		// Сервер что-то прислал в старое и узнал, что его больше нет
		socketsOpen.get("/first")("ping"); await until(() => !socketsOpen.has("/first"), "старое закрылось");
		socketsOpen.get("/second")("ping"); await until(() => socketsHeard.includes("/second pong"), "новое работает");
		await f.waitForFunction(() => log.length > 1); assert.deepEqual(await log(), ["ping", "pong"]); assert.ok(!socketsHeard.includes("/first pong"));
		return t;
	},
	async "эмодзи на клавиатуре"() {
		const t = await open("emoji"), f = await t.app();
		await f.evaluate(() => { document.body.innerHTML = `<input id="a"><input id="n" inputmode="numeric"><input id="m" type="email">`; });
		const kb = t.page.getByRole("group", { name: "Клавиатура" }), key = name => kb.getByRole("button", { name, exact: true });
		const group = name => kb.getByRole("region", { name, exact: true });
		const value = v => f.waitForFunction(x => a.value === x, v);
		await f.locator("#a").click(); await kb.waitFor();
		const height = await kb.evaluate(e => e.offsetHeight);
		await key("Эмодзи").click();
		assert.equal(await kb.evaluate(e => e.offsetHeight), height, "высота та же");
		assert.equal(await group("Недавние").count(), 0);
		// Составные эмодзи вставляются и стираются целиком
		const family = "👨‍👩‍👧", flag = "🇺🇦", thumb = "👍🏽";
		await group("Люди и жесты").getByText(thumb, { exact: true }).click(); await value(thumb);
		await group("Люди и жесты").getByText(family, { exact: true }).click(); await value(thumb + family);
		// Кнопка группы прокручивает к ней
		await key("Символы и флаги").click();
		assert.ok(await group("Символы и флаги").evaluate(e => { const r = e.getBoundingClientRect(), p = e.parentElement.getBoundingClientRect(); return r.top < p.bottom - 20 && r.bottom > p.top; }), "группа видна");
		await group("Символы и флаги").getByText(flag, { exact: true }).click(); await value(thumb + family + flag);
		assert.equal(await f.evaluate(() => document.activeElement.id), "a", "фокус остался в поле");
		await key("Backspace").click(); await value(thumb + family);
		await key("Backspace").click(); await value(thumb);
		// Недавние появляются при следующем открытии, последнее первым
		await key("АБВ").click(); await key("ф").or(key("Ф")).waitFor();
		await key("Эмодзи").click();
		assert.deepEqual(await group("Недавние").getByRole("button").allTextContents(), [flag, family, thumb]);
		// Во всех группах нет повторов
		const all = await kb.locator("section:not(:first-child) button").allTextContents();
		assert.equal(new Set(all).size, all.length); assert.ok(all.length > 150);
		// Для цифр и почты эмодзи нет
		for (const id of ["n", "m"]) { await f.locator("#" + id).click(); await key("Backspace").waitFor(); await t.page.waitForTimeout(100); assert.equal(await key("Эмодзи").count(), 0, id); }
		return t;
	},
	async "экранная клавиатура"() {
		const t = await open("keyboard");
		const f = await t.app();
		await f.evaluate(() => {
			document.body.innerHTML = `<form><input id="a"><button>Ок</button></form><textarea id="b"></textarea><input id="n" inputmode="numeric"><input id="s" type="search">`;
			window.log = [];
			a.addEventListener("input", e => log.push(e.data));
			document.forms[0].onsubmit = e => { e.preventDefault(); window.sent = a.value; };
		});
		const kb = t.page.getByRole("group", { name: "Клавиатура" });
		const press = async (...keys) => { for (const k of keys) await kb.getByRole("button", { name: k, exact: true }).click(); };
		const value = (id, v) => f.waitForFunction(([i, x]) => document.getElementById(i).value === x, [id, v]);
		// Программный focus() без касания клавиатуру не вызывает
		const auto = await open("keyboard-auto", "/focus");
		await auto.page.waitForTimeout(700); assert.equal(await auto.page.getByRole("group", { name: "Клавиатура" }).count(), 0);
		await auto.page.close(); await t.page.bringToFront();
		const tall = await f.evaluate(() => innerHeight);
		await f.locator("#a").click(); await kb.waitFor();
		await f.waitForFunction(h => innerHeight === h - 290, tall);
		// Первая буква заглавная сама, дальше строчные; фокус остаётся в поле
		await press("П"); await press("р", "и", "в", "Backspace", "в", "Пробел"); await value("a", "Прив ");
		assert.equal(await f.evaluate(() => document.activeElement.id), "a");
		assert.deepEqual(await f.evaluate(() => log.slice(0, 3)), ["П", "р", "и"]);
		await press("Раскладка", "h", "i", "123", "1", "!", "ABC", "Shift", "Z", "z"); await value("a", "Прив hi1!Zz");
		// Удержание: е превращается в ё
		await press("Раскладка");
		await kb.getByRole("button", { name: "е", exact: true }).click({ delay: 550 }); await value("a", "Прив hi1!Zzё");
		await press("Enter"); await f.waitForFunction(() => window.sent === "Прив hi1!Zzё");
		await f.locator("#b").click(); await press("Я", "Enter", "Я"); await value("b", "Я\nЯ");
		await f.locator("#n").click(); await press("4", "2"); await value("n", "42"); assert.equal(await kb.getByRole("button", { name: "Shift" }).count(), 0);
		await f.locator("#s").click(); await kb.getByText("найти").waitFor();
		await press("Скрыть клавиатуру"); await kb.waitFor({ state: "detached" });
		assert.equal(await f.evaluate(() => document.activeElement.tagName), "BODY");
		// Обычное, не мгновенное нажатие на кнопки Telegram: клавиатура остаётся, кнопка не уезжает из-под пальца
		await f.evaluate(() => {
			window.hits = [];
			Telegram.WebApp.MainButton.setText("Готово").show().onClick(() => hits.push("main"));
			Telegram.WebApp.BackButton.show().onClick(() => { hits.push("back"); a.remove(); });
		});
		await f.locator("#a").click(); await kb.waitFor();
		await t.page.getByRole("button", { name: "Готово", exact: true }).click({ delay: 150 });
		await t.page.locator("[data-telegram=back]").click({ delay: 150 });
		await f.waitForFunction(() => hits.join() === "main,back");
		// Поле исчезло вместе с формой: клавиатуре больше некуда печатать
		await kb.waitFor({ state: "detached" });
		return t;
	},
	async "полосы прокрутки на iPhone: поверх страницы и гаснут"() { return scrollbarTest("iphone16pro", "ios", [0, 0, 0, 0, 0]); },
	async "полосы прокрутки на Android: поверх страницы и гаснут"() { return scrollbarTest("pixel8", "android", [0, 0, 0, 0, 7]); },
	async "полосы прокрутки на компьютере: обычные"() { return scrollbarTest("tdesktop", "tdesktop", null); },
	async "чужой сайт только с разрешения"() {
		const app = origin.replace("localhost", "app.test");
		// Пока доступа нет, приложение не открывается и мост на сайт не попадает
		const page = await ctx.newPage(), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.goto(`${base}?url=${encodeURIComponent(`${app}/locked`)}`);
		await page.getByRole("button", { name: "Разрешить доступ к app.test" }).waitFor();
		assert.equal(await page.locator("iframe").count(), 0); assert.equal(seen["/locked"], undefined);
		// То же расширение, но доступ уже выдан: окно Chrome с вопросом тест нажать не может
		const dir = mkdtempSync(path.join(tmpdir(), "tg-emulator-access-")), ext = path.join(dir, "ext");
		cpSync(dist, ext, { recursive: true });
		const manifest = JSON.parse(readFileSync(path.join(ext, "manifest.json"), "utf8"));
		manifest.host_permissions.push("http://app.test/*", "https://app.test/*");
		writeFileSync(path.join(ext, "manifest.json"), JSON.stringify(manifest));
		const other = await chromium.launchPersistentContext(path.join(dir, "user"), {
			...(executablePath ? { executablePath } : { channel: "chromium" }), headless: true, env: { ...process.env, LANGUAGE: "ru" },
			args: ["--lang=ru", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--host-resolver-rules=MAP app.test 127.0.0.1"],
		});
		try {
			const sw = other.serviceWorkers()[0] ?? await other.waitForEvent("serviceworker"), open = await other.newPage();
			await open.goto(`${sw.url().replace("background.js", "emulator.html")}?url=${encodeURIComponent(`${app}/strict`)}`);
			const frame = await (await open.waitForSelector("iframe")).contentFrame();
			await frame.waitForFunction(() => window.Telegram?.WebApp?.platform === "ios");
			assert.match(seen["/strict"].ua, /iPhone/);
		} finally {
			await other.close();
			rmSync(dir, { recursive: true, force: true });
		}
		return { errors };
	},
	async "токен не попадает на диск"() {
		const t = await open("secret", "/", { botToken: TOKEN, webhookSecret: "s3", botName: "Мой бот" });
		await t.app();
		const stored = () => worker.evaluate(async o => ({
			disk: JSON.stringify(await chrome.storage.local.get(`settings:${o}`)), memory: (await chrome.storage.session.get(`secret:${o}`))[`secret:${o}`],
		}), t.appOrigin);
		// Старые настройки с токеном на диске очищаются при открытии
		let s = await stored();
		assert.ok(!s.disk.includes(TOKEN) && !s.disk.includes("s3") && s.disk.includes("Мой бот"));
		assert.deepEqual(s.memory, { botToken: TOKEN, webhookSecret: "s3" });
		await t.page.getByRole("tab", { name: "Бот" }).click();
		await t.page.getByLabel("Токен").fill("999999:другой"); await t.page.waitForTimeout(500);
		s = await stored(); assert.ok(!s.disk.includes("999999:")); assert.equal(s.memory.botToken, "999999:другой");
		await t.page.reload(); await t.app(); await t.page.getByRole("tab", { name: "Бот" }).click();
		assert.equal(await t.page.getByLabel("Токен").inputValue(), "999999:другой");
		return t;
	},
	async "старый мост после обновления: предупреждение и перезагрузка"() {
		const dir = mkdtempSync(path.join(tmpdir(), "tg-emulator-old-")), ext = path.join(dir, "ext"), user = path.join(dir, "user");
		cpSync(dist, ext, { recursive: true });
		const fresh = readFileSync(path.join(ext, "bridge.js"), "utf8");
		writeFileSync(path.join(ext, "bridge.js"), fresh.replace(/hello: "\w+"/, 'hello: "old"'));
		mkdirSync(path.join(user, "Default"), { recursive: true });
		writeFileSync(path.join(user, "Default/Preferences"), JSON.stringify({ extensions: { ui: { developer_mode: true } } }));
		const old = await chromium.launchPersistentContext(user, {
			...(executablePath ? { executablePath } : { channel: "chromium" }), headless: true, env: { ...process.env, LANGUAGE: "ru" },
			args: ["--lang=ru", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
		});
		try {
			const sw = old.serviceWorkers()[0] ?? await old.waitForEvent("serviceworker");
			const page = await old.newPage(), errors = [];
			page.on("pageerror", e => errors.push(e.message));
			await page.goto(`${sw.url().replace("background.js", "emulator.html")}?url=${encodeURIComponent(origin)}`);
			const reload = page.getByRole("button", { name: "Перезагрузить расширение" });
			await reload.waitFor();
			writeFileSync(path.join(ext, "bridge.js"), fresh);
			// Перезагрузка закрывает и саму вкладку, иногда раньше, чем Playwright получит ответ на клик
			const click = reload.click().catch(e => { if (!/has been closed/.test(e.message)) throw e; });
			const [again] = await Promise.all([old.waitForEvent("page"), click]);
			// Пока приложение не загрузилось, выполнять команду негде
			await again.frameLocator("iframe").locator("h1").waitFor();
			await again.getByLabel("Команда").fill("1 + 1"); await again.getByLabel("Команда").press("Enter");
			await again.locator("[data-dir=res]").getByText("2", { exact: true }).waitFor();
			assert.equal(await again.getByRole("button", { name: "Перезагрузить расширение" }).count(), 0);
			return { errors };
		} finally {
			await old.close();
			rmSync(dir, { recursive: true, force: true });
		}
	},
	async "панель: настройки, все вкладки"() {
		const t = await open("panel");
		const f = await t.app();
		for (const tab of ["Устройство", "Тема", "Данные", "Датчики", "Запуск"]) await t.page.getByRole("tab", { name: tab }).click();
		await t.page.getByLabel("Имя", { exact: true }).fill("Анна");
		await t.page.getByRole("button", { name: "Перезапустить: настройки изменены" }).click();
		await t.page.getByRole("button", { name: "Перезапустить", exact: true }).waitFor();
		await t.page.waitForTimeout(300);
		assert.equal(await (await t.app()).evaluate(() => Telegram.WebApp.initDataUnsafe.user.first_name), "Анна");
		return t;
	},
};

// Аргументы: часть названия теста и/или шард вида 1/3. Внутри браузера тесты идут по очереди:
// фоновые вкладки Chrome замедляет, поэтому параллелить нужно отдельными процессами (см. test/run.mjs).
const args = process.argv.slice(2);
const [shard, total] = (args.find(a => /^\d+\/\d+$/.test(a)) ?? "1/1").split("/").map(Number);
const only = args.find(a => !/^\d+\/\d+$/.test(a)) ?? "";
const selected = Object.entries(tests).filter(([name], i) => name.includes(only) && i % total === shard - 1);

let failed = 0;
for (const [name, fn] of selected) {
	const started = Date.now();
	let timer, error;
	try {
		const limit = new Promise((_, no) => { timer = setTimeout(() => no(new Error("тест не уложился в 20 с")), 20000); });
		const { errors } = await Promise.race([fn(), limit]);
		assert.deepEqual(errors, [], "ошибки на странице эмулятора");
	} catch (e) {
		failed++;
		error = e;
	}
	clearTimeout(timer);
	console.log(`${error ? "FAIL" : "ok  "} ${name} (${((Date.now() - started) / 1000).toFixed(1)} с)${error ? `\n${error.stack}\n` : ""}`);
	for (const page of ctx.pages().slice(1)) await page.close();
}
await ctx.close();
server.close();
telegram.close(); telegram.closeAllConnections();
rmSync(profile, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
