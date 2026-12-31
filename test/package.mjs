// Проверяет npm-пакет так, как им пользуются: пустая папка, команды и примеры из README.
// Ничего не публикует: пакет отдаёт временный реестр на этом компьютере, остальное берётся с npmjs.org
import assert from "node:assert/strict";
import { exec, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import http from "node:http";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const root = path.resolve(import.meta.dirname, ".."), run = promisify(exec);
// На Windows tmpdir() бывает коротким (RUNNER~1), а у пользователей папки обычные
const temp = realpathSync.native(mkdtempSync(path.join(tmpdir(), "tg-package-")));
const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
await run(`npm pack --ignore-scripts --pack-destination "${temp}"`, { cwd: root });
const tarball = readFileSync(path.join(temp, `${manifest.name}-${manifest.version}.tgz`));

const registry = http.createServer((req, res) => {
	if (!req.url.startsWith(`/${manifest.name}`)) return res.writeHead(302, { location: "https://registry.npmjs.org" + req.url }).end();
	if (req.url.endsWith(".tgz")) return res.end(tarball);
	const { private: _, devDependencies, ...published } = manifest;
	const dist = { tarball: `${address}/${manifest.name}/-/package.tgz`, integrity: "sha512-" + createHash("sha512").update(tarball).digest("base64") };
	res.setHeader("content-type", "application/json").end(JSON.stringify({ name: manifest.name, "dist-tags": { latest: manifest.version }, versions: { [manifest.version]: { ...published, dist } } }));
});
await new Promise(done => registry.listen(0, done));
const address = `http://localhost:${registry.address().port}`;

const shell = async (dir, command, extra) => {
	const env = { ...process.env, npm_config_registry: address, npm_config_cache: path.join(temp, "cache-" + path.basename(dir)), npm_config_yes: "true", npm_config_audit: "false", npm_config_fund: "false", ...extra };
	try {
		return (await run(command, { cwd: dir, env, maxBuffer: 1e8 })).stdout;
	} catch (e) {
		throw new Error(`${command}\n${e.stdout}\n${e.stderr}`);
	}
};
const folder = name => { const dir = path.join(temp, name); mkdirSync(dir); return dir; };

/** Команда хелпера ведёт себя как кнопка «Повернуть»: закреплённое приложение не поворачивается, пока его не отпустят */
const ROTATION = `import { expect, test } from 'telegram-mini-app-emulator/playwright';

test('setLandscape respects lockOrientation', async ({ telegram }) => {
	const app = await telegram.open('/', { device: 'pixel8' });
	const width = () => app.locator('body').evaluate(() => innerWidth);
	const lying = async () => { const box = await telegram.device.boundingBox(); return box!.width > box!.height; };
	const call = (name: string) => app.locator('body').evaluate((_, key) => (window as any).Telegram.WebApp[key](), name);
	const portrait = await width();

	await telegram.setLandscape();
	await expect.poll(width).toBeGreaterThan(portrait);
	await telegram.setLandscape(); // already lying: nothing changes
	expect(await lying()).toBe(true);
	await telegram.setLandscape(false);
	await expect.poll(width).toBe(portrait);

	await call('lockOrientation');
	await expect.poll(async () => (await telegram.events('web_app_toggle_orientation_lock')).length).toBe(1);
	await telegram.setLandscape();
	await expect.poll(lying).toBe(true);
	await telegram.page.waitForTimeout(300);
	expect(await width()).toBe(portrait);
	await telegram.setLandscape(false);
	await expect.poll(lying).toBe(false);

	await telegram.setLandscape();
	await call('unlockOrientation');
	await expect.poll(width).toBeGreaterThan(portrait);
	expect(await lying()).toBe(true);
});
`;

/** Имя бота в шапке задаётся из теста, без токена и сети */
const BOT_NAME = `import { expect, test } from 'telegram-mini-app-emulator/playwright';

test('botName is shown in the header', async ({ telegram }) => {
	await telegram.open('/', { botName: 'My Radio' });
	await expect(telegram.device.getByText('My Radio', { exact: true })).toBeVisible();
});
`;

/** Язык телефона меняет и language_code, как в панели. Явно заданный language_code важнее */
const LANGUAGE = `import { expect, test } from 'telegram-mini-app-emulator/playwright';

test('language changes language_code too', async ({ telegram }) => {
	const open = async (options: Parameters<typeof telegram.open>[1]) => {
		const app = await telegram.open('/', options);
		return app.locator('body').evaluate(() => {
			const { user } = (window as any).Telegram.WebApp.initDataUnsafe;
			return [navigator.language, user.language_code, user.first_name];
		});
	};
	const [, , name] = await open({});
	expect(await open({})).toEqual(['en-US', 'en', name]);
	expect(await open({ language: 'ru-RU' })).toEqual(['ru-RU', 'ru', name]);
	expect(await open({ language: 'pt-PT', user: { first_name: 'Rui' } })).toEqual(['pt-PT', 'pt-pt', 'Rui']);
	expect(await open({ language: 'de-DE', user: { language_code: 'uk' } })).toEqual(['de-DE', 'uk', 'Rui']);
	expect(await open({ language: 'en-GB' })).toEqual(['en-GB', 'en', 'Rui']);
});
`;

/** Приложение грузится 5 секунд и не вызывает ready(): снимок ждёт, пока уйдёт заставка. Заодно имя в шапке */
const slowScreenshot = async dir => {
	const loaded = {};
	const server = http.createServer((req, res) => {
		const [, page, slow] = req.url.split("/");
		if (slow) return setTimeout(() => { loaded[page] = Date.now(); res.end(); }, 5000);
		res.setHeader("content-type", "text/html").end(`<!doctype html><script src="https://telegram.org/js/telegram-web-app.js"></script><h1>Slow</h1><img src="/${page}/slow">`);
	});
	await new Promise(done => server.listen(0, done));
	const shoot = async (page, options = "") => {
		await shell(dir, `npx telegram-mini-app-emulator --fresh --target http://localhost:${server.address().port}/${page} --screenshot ${page}.png ${options}`);
		const file = path.join(dir, `${page}.png`);
		assert.ok(loaded[page] && statSync(file).mtimeMs > loaded[page], "снимок сделан до конца загрузки");
		return readFileSync(file);
	};
	try {
		const [plain, named] = await Promise.all([shoot("plain"), shoot("named", '--bot-name "My Radio"')]);
		assert.ok(!plain.equals(named), "имя бота видно на снимке");
	} finally {
		server.close(); server.closeAllConnections();
	}
};

/** Второй телефон, сворачивание, сеть, жесты и снимки из теста */
const PHONE = `import { readFileSync } from 'node:fs';
import { expect, test } from 'telegram-mini-app-emulator/playwright';

// Три браузера сразу: на медленной машине это дольше обычных 30 секунд
test.describe.configure({ timeout: 90_000 });

test('two users with their own storage', async ({ telegram }) => {
	const me = await telegram.open('/', { device: 'pixel8' });
	const friend = await telegram.anotherUser({ first_name: 'Anna' }), third = await telegram.anotherUser();
	const theirs = await friend.open('/', { startParam: 'game42', device: 'iphonese' });
	const others = await third.open('/', { user: { first_name: 'Bob' } });
	const state = (app: typeof me) => app.locator('body').evaluate(() => {
		const { user, start_param } = (window as any).Telegram.WebApp.initDataUnsafe;
		return { id: user.id, name: user.first_name, start: start_param, saved: localStorage.getItem('who') };
	});
	await me.locator('body').evaluate(() => localStorage.setItem('who', 'me'));
	const [a, b, c] = [await state(me), await state(theirs), await state(others)];
	expect(a.saved).toBe('me');
	expect(b).toMatchObject({ name: 'Anna', start: 'game42', saved: null });
	expect(c).toMatchObject({ name: 'Bob', saved: null });
	expect(new Set([a.id, b.id, c.id]).size).toBe(3);
});

test('minimize, sleep and network', async ({ telegram }) => {
	await expect(telegram.minimize()).rejects.toThrow('telegram.open()');
	const app = await telegram.open('/'), body = app.locator('body');
	await body.evaluate(() => { (window as any).ticks = 0; setInterval(() => (window as any).ticks++, 20); });
	const ticks = () => body.evaluate(() => (window as any).ticks as number);
	const active = () => body.evaluate(() => (window as any).Telegram.WebApp.isActive as boolean);
	await telegram.minimize();
	await expect.poll(active).toBe(false);
	const before = await ticks();
	await expect.poll(ticks).toBeGreaterThan(before);
	await telegram.restore();
	await expect.poll(active).toBe(true);
	await telegram.minimize({ sleep: true });
	await telegram.page.waitForTimeout(100);
	const asleep = await ticks();
	await telegram.page.waitForTimeout(200);
	expect(await ticks()).toBe(asleep);
	await telegram.restore();
	await expect.poll(ticks).toBeGreaterThan(asleep);

	await expect(telegram.minimize({ sleep: 'deep' as any })).rejects.toThrow('Unknown sleep');
	await telegram.minimize({ sleep: 'silent' });
	const silent = await ticks();
	await telegram.page.waitForTimeout(200);
	expect(await ticks()).toBe(silent);
	await telegram.restore();
	await expect.poll(ticks).toBeGreaterThan(silent);

	const load = () => body.evaluate(async () => { const at = Date.now(); return fetch('/').then(() => Date.now() - at, () => -1); });
	await telegram.setOffline();
	expect(await load()).toBe(-1);
	await telegram.setNetwork('slow');
	expect(await load()).toBeGreaterThan(1900);
	await telegram.setOffline();
	await telegram.open('/');
	expect(await load()).toBeGreaterThanOrEqual(0);
});

test('a press of normal length with the keyboard open', async ({ telegram }) => {
	const app = await telegram.open('/', { device: 'pixel8' }), body = app.locator('body');
	await body.evaluate(el => {
		el.innerHTML = '<div style="height:100vh;display:flex;flex-direction:column;justify-content:center"><input id="field"><button id="go" style="height:40px">Go</button></div>';
		(window as any).clicks = 0;
		document.getElementById('go')!.onclick = () => (window as any).clicks++;
	});
	const field = app.locator('#field'), go = app.locator('#go');
	await field.fill('a');
	await go.click({ delay: 150 });
	await expect(telegram.keyboard).toBeHidden();
	await telegram.openKeyboard(field);
	await go.click({ delay: 150 });
	await expect(telegram.keyboard).toBeHidden();
	await field.fill('b');
	await telegram.swipe(go, 'right', { distance: 5 });
	await expect(telegram.keyboard).toBeHidden();
	expect(await body.evaluate(() => (window as any).clicks)).toBe(3);
});

test('scrolling to a field while the keyboard is sliding in', async ({ telegram }) => {
	const app = await telegram.open('/', { device: 'pixel8' }), body = app.locator('body'), { page } = telegram;
	await body.evaluate(el => {
		el.innerHTML = '<input id="top"><div style="height:900px"></div><input id="low">';
		(window as any).clicks = 0;
		addEventListener('click', () => (window as any).clicks++);
	});
	const frame = page.locator('iframe[title="Mini App"]'), before = (await frame.boundingBox())!;
	// The slide stops halfway, as if the test were that fast
	const pause = await page.addStyleTag({ content: '[data-telegram=keyboard] { animation-play-state: paused !important; animation-delay: -.15s !important; }' });
	await app.locator('#top').fill('a');
	await telegram.keyboard.waitFor();
	await expect.poll(() => body.evaluate(() => innerHeight)).toBeLessThan(600);
	await app.locator('#low').evaluate(e => e.scrollIntoView({ block: 'center' }));
	await page.waitForTimeout(100);
	const after = (await frame.boundingBox())!;
	expect([after.x, after.y]).toEqual([before.x, before.y]);
	await pause.evaluate(e => (e as Element).remove());

	// restore() returns when the app has arrived
	await telegram.minimize();
	await page.waitForTimeout(400);
	await telegram.restore();
	expect((await frame.boundingBox())!.y).toBe(before.y);
	await page.mouse.click(before.x + 100, before.y + 200);
	await expect.poll(() => body.evaluate(() => (window as any).clicks)).toBe(1);
});

test('settings in the menu', async ({ telegram }) => {
	await expect(telegram.openSettings()).rejects.toThrow('telegram.open()');
	for (const options of [{ language: 'de-DE' }, { device: 'pixel8', language: 'ru-RU', mode: 'fullscreen' }] as const) {
		const app = await telegram.open('/', options), body = app.locator('body');
		// The button appears later than the call, like in an app that is still loading
		const pressed = () => body.evaluate(() => (window as any).pressed);
		await body.evaluate(() => {
			const { SettingsButton } = (window as any).Telegram.WebApp;
			(window as any).pressed = 0;
			SettingsButton.onClick(() => (window as any).pressed++);
			setTimeout(() => SettingsButton.show(), 300);
		});
		await telegram.openSettings();
		await expect.poll(pressed).toBe(1);
		// The user has already opened the menu
		await telegram.page.locator('[data-telegram="menu"]').click();
		await telegram.openSettings();
		await expect.poll(pressed).toBe(2);
		await expect(telegram.page.getByRole('menu')).toHaveCount(0);
	}
	await telegram.minimize();
	await expect(telegram.openSettings()).rejects.toThrow('telegram.restore()');
	await telegram.restore();
	await telegram.app.locator('body').evaluate(() => (window as any).Telegram.WebApp.SettingsButton.hide());
	await expect.poll(async () => (await telegram.events('web_app_setup_settings_button')).at(-1)?.data.is_visible).toBe(false);
	await expect(telegram.openSettings()).rejects.toThrow('SettingsButton.show()');
});

test('swipe and screenshot', async ({ telegram }, info) => {
	const app = await telegram.open('/', { haptics: false }), body = app.locator('body');
	await body.evaluate(el => {
		el.innerHTML = '<div id="box" style="width:200px;height:200px;margin:150px 60px;background:red"></div>';
		const box = document.getElementById('box')!, moves: PointerEvent[] = [];
		box.onpointerdown = e => { moves.length = 0; moves.push(e); box.setPointerCapture(e.pointerId); };
		box.onpointermove = e => { if (e.buttons) moves.push(e); };
		box.onpointerup = e => {
			const near = moves.filter(m => e.timeStamp - m.timeStamp < 100), first = near[0] ?? e, start = moves[0];
			(window as any).swipe = { dx: Math.round(e.clientX - start.clientX), dy: Math.round(e.clientY - start.clientY), moving: near.length > 1 && Math.hypot(e.clientX - first.clientX, e.clientY - first.clientY) > 20 };
		};
	});
	const last = () => body.evaluate(() => (window as any).swipe);
	await telegram.swipe(app.locator('#box'), 'down', { distance: 120 });
	expect(await last()).toEqual({ dx: 0, dy: 120, moving: false });
	await telegram.swipe(app.locator('#box'), 'left', { flick: true, distance: 90, position: { x: 150, y: 20 } });
	expect(await last()).toEqual({ dx: -90, dy: 0, moving: true });

	// At the edge of the app the finger stops and is lifted, whatever the direction
	const box = app.locator('#box');
	for (const [direction, place] of [['down', 'left:60px;bottom:0'], ['up', 'left:60px;top:0'], ['left', 'left:0;top:200px'], ['right', 'right:0;top:200px']] as const) {
		await box.evaluate((el, css) => { el.setAttribute('style', 'position:fixed;width:100px;height:60px;background:red;' + css); (window as any).swipe = null; }, place);
		await telegram.swipe(box, direction, { distance: 400 });
		await expect.poll(last, direction).not.toBeNull();
		const { dx, dy } = await last(), gone = Math.abs(dx) + Math.abs(dy);
		expect(gone).toBeGreaterThan(15);
		expect(gone).toBeLessThan(60);
	}
	await expect(telegram.swipe(box, 'right', { position: { x: 99, y: 30 } })).rejects.toThrow('no room');
	await box.evaluate(el => el.setAttribute('style', 'width:200px;height:200px;margin:150px 60px;background:red'));

	await body.evaluate(() => (window as any).Telegram.WebApp.HapticFeedback.impactOccurred('light'));
	await expect.poll(async () => (await telegram.events('web_app_trigger_haptic_feedback')).length).toBe(1);
	await expect(telegram.device.getByText('impact')).toHaveCount(0);

	// The picture waits for a movement made by a script and equals the final state
	const run = (ms: number) => body.evaluate((_, time) => {
		const box = document.getElementById('box')!, start = performance.now();
		const step = () => { const part = Math.min(1, (performance.now() - start) / time); box.style.translate = part * 100 + 'px'; if (part < 1) requestAnimationFrame(step); };
		step();
	}, ms);
	await run(1500);
	const file = info.outputPath('deep/shot.png'), shot = await telegram.screenshot({ path: file });
	expect(await body.evaluate(() => document.getElementById('box')!.style.translate)).toBe('100px');
	expect(shot.equals(await telegram.screenshot())).toBe(true);
	expect(readFileSync(file).equals(shot)).toBe(true);
	// Endless movement: the limit ends the wait
	await run(60_000);
	const at = Date.now();
	await telegram.screenshot({ timeout: 800 });
	expect(Date.now() - at).toBeLessThan(4000);
	const moved = () => body.evaluate(() => document.getElementById('box')!.style.translate);
	const now = Date.now(), first = await telegram.screenshot({ wait: false });
	expect(Date.now() - now).toBeLessThan(4000);
	await expect.poll(moved).not.toBe(await moved());
	expect(first.length).toBeGreaterThan(0);
});
`;

/** telegram.org недоступен: без копии SDK ошибка называет файл, а с копией, даже старой, всё работает */
const offline = async dir => {
	const cache = path.join(dir, "cache"), copy = path.join(cache, "telegram-mini-app-emulator/telegram-web-app.js");
	writeFileSync(path.join(dir, "offline.mjs"), 'const real = fetch; globalThis.fetch = (url, ...rest) => String(url).includes("telegram.org") ? Promise.reject(new Error("offline")) : real(url, ...rest);');
	mkdirSync(path.join(dir, "offline"));
	writeFileSync(path.join(dir, "offline/sdk.spec.ts"), `import { test } from 'telegram-mini-app-emulator/playwright';
test.use({ launchOptions: { args: ['--host-resolver-rules=MAP telegram.org ~NOTFOUND'] } });
test('opens', async ({ telegram }) => { await telegram.open('/'); });
`);
	const config = readFileSync(path.join(dir, "playwright.config.ts"), "utf8");
	assert.match(config, /testDir: 'tests'/);
	writeFileSync(path.join(dir, "offline.config.ts"), config.replace("testDir: 'tests'", "testDir: 'offline'"));
	// На Linux там же лежат браузеры Playwright
	const browsers = process.platform === "linux" && { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? path.join(homedir(), ".cache/ms-playwright") };
	const env = { ...browsers, XDG_CACHE_HOME: cache, NODE_OPTIONS: `--import=${pathToFileURL(path.join(dir, "offline.mjs"))}` };
	const test = () => shell(dir, "npx playwright test -c offline.config.ts --output offline-results", env);
	await assert.rejects(test(), /SDK did not load: https:\/\/telegram\.org\/js\/telegram-web-app\.js \(net::/);
	mkdirSync(path.dirname(copy), { recursive: true });
	writeFileSync(copy, await (await fetch("https://telegram.org/js/telegram-web-app.js")).text());
	utimesSync(copy, new Date("2026-01-02"), new Date("2026-01-02"));
	assert.match(await test(), /1 passed/);
	assert.ok(statSync(copy).mtimeMs > Date.parse("2026-01-02") + 1000, "следующая попытка скачать отложена");
};

/** Серия снимков одной командой. Приложение запоминает язык, и следующий снимок не должен его увидеть */
const series = async dir => {
	const got = [];
	const server = http.createServer((req, res) => {
		if (req.url.startsWith("/got")) { got.push(decodeURIComponent(req.url.slice(5))); return res.end(); }
		if (req.url.includes("sdk-is-missing")) return res.writeHead(404).end();
		if (req.url === "/broken") return res.setHeader("content-type", "text/html").end('<!doctype html><script src="/sdk-is-missing.js"></script>');
		res.setHeader("content-type", "text/html").setHeader("set-cookie", "seen=1").end(`<!doctype html><script src="https://telegram.org/js/telegram-web-app.js"></script><h1 id="h"></h1><script>
			const was = [localStorage.saved, sessionStorage.saved, "${req.headers.cookie ?? ""}"].filter(Boolean).join();
			localStorage.saved = sessionStorage.saved = h.textContent = navigator.language;
			fetch("/got?" + encodeURIComponent([Telegram.WebApp.initDataUnsafe.user.language_code, Telegram.WebApp.platform, Telegram.WebApp.colorScheme, was || "clean"].join(" ")));
		</script>`);
	});
	await new Promise(done => server.listen(0, done));
	const command = `npx telegram-mini-app-emulator --target http://localhost:${server.address().port}`;
	try {
		await Promise.all([
			shell(dir, `${command} --language ru,de --device pixel8,iphonese --theme dark --screenshot shots`),
			// SDK не загрузился: ошибка называет адрес
			assert.rejects(shell(dir, `${command}/broken --screenshot broken.png`), /never talked to Telegram[\s\S]*Errors on the page[\s\S]*sdk-is-missing\.js/),
		]);
		assert.deepEqual(readdirSync(path.join(dir, "shots")).sort(), ["iphonese-de-dark.png", "iphonese-ru-dark.png", "pixel8-de-dark.png", "pixel8-ru-dark.png"]);
		assert.deepEqual(got, ["ru android dark clean", "de android dark clean", "ru ios dark clean", "de ios dark clean"]);
		await assert.rejects(shell(dir, `${command} --language ru,de`), /Add --screenshot/);
		await assert.rejects(shell(dir, `${command} --language ru,de --screenshot a.png`), /need a folder/);
		await assert.rejects(shell(dir, `${command} --device pixel8,nokia --screenshot bad`), /Unknown device "nokia"/);
	} finally {
		server.close(); server.closeAllConnections();
	}
};

/** Чужое приложение и тест, скопированный из README */
const example = async () => {
	const dir = folder("example"), port = 20000 + process.pid % 20000;
	const [config, spec] = [...readFileSync(path.join(root, "README.md"), "utf8").matchAll(/```ts\n([\s\S]*?)```/g)].map(m => m[1]);
	writeFileSync(path.join(dir, "index.html"), '<!doctype html><title>Mine</title><script src="https://telegram.org/js/telegram-web-app.js"></script><h1>Mine</h1>');
	writeFileSync(path.join(dir, "serve.js"), `require("http").createServer((q, r) => r.setHeader("content-type", "text/html").end(require("fs").readFileSync("index.html"))).listen(${port})`);
	writeFileSync(path.join(dir, "package.json"), '{"name":"mine","scripts":{"dev":"node serve.js"}}');
	writeFileSync(path.join(dir, "playwright.config.ts"), config.replaceAll("5173", port));
	mkdirSync(path.join(dir, "tests"));
	writeFileSync(path.join(dir, "tests/telegram.spec.ts"), spec);
	writeFileSync(path.join(dir, "tests/rotation.spec.ts"), ROTATION);
	writeFileSync(path.join(dir, "tests/bot-name.spec.ts"), BOT_NAME);
	writeFileSync(path.join(dir, "tests/language.spec.ts"), LANGUAGE);
	writeFileSync(path.join(dir, "tests/phone.spec.ts"), PHONE);
	await shell(dir, "npm install -D telegram-mini-app-emulator @playwright/test && npx playwright install chromium");
	console.log(await shell(dir, "npx playwright test"));
	const app = spawn(process.execPath, ["serve.js"], { cwd: dir });
	try {
		await new Promise(done => setTimeout(done, 500));
		await shell(dir, `npx telegram-mini-app-emulator --target http://localhost:${port} --screenshot app.png`);
		assert.ok(existsSync(path.join(dir, "app.png")));
		await slowScreenshot(dir);
		await series(dir);
		await offline(dir);
	} finally {
		app.kill();
	}
};

/** Новое приложение из шаблона */
const starter = async () => {
	const dir = folder("starter");
	await shell(dir, "npx telegram-mini-app-emulator create my-app && cd my-app && npm install && npx playwright install chromium");
	console.log(await shell(dir, "cd my-app && npm test && npm run build"));
};

const results = await Promise.allSettled([example(), starter()]);
registry.close(); registry.closeAllConnections();
rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
for (const r of results) if (r.reason) console.error(r.reason.message);
const ok = results.every(r => !r.reason);
console.log(ok ? "Пакет работает по README" : "README и пакет расходятся");
process.exit(ok ? 0 : 1);
