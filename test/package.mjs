// Проверяет npm-пакет так, как им пользуются: пустая папка, команды и примеры из README.
// Ничего не публикует: пакет отдаёт временный реестр на этом компьютере, остальное берётся с npmjs.org
import assert from "node:assert/strict";
import { exec, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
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

const shell = async (dir, command) => {
	const env = { ...process.env, npm_config_registry: address, npm_config_cache: path.join(temp, "cache-" + path.basename(dir)), npm_config_yes: "true", npm_config_audit: "false", npm_config_fund: "false" };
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
	await shell(dir, "npm install -D telegram-mini-app-emulator @playwright/test && npx playwright install chromium");
	console.log(await shell(dir, "npx playwright test"));
	const app = spawn(process.execPath, ["serve.js"], { cwd: dir });
	try {
		await new Promise(done => setTimeout(done, 500));
		await shell(dir, `npx telegram-mini-app-emulator --target http://localhost:${port} --screenshot app.png`);
		assert.ok(existsSync(path.join(dir, "app.png")));
		await slowScreenshot(dir);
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
