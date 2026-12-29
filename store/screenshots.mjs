// Снимки для README и Chrome Web Store: yarn build && node store/screenshots.mjs
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const root = path.resolve(import.meta.dirname, ".."), dist = path.join(root, "dist");
const server = http.createServer((req, res) => {
	if (req.url === "/sdk.js") return res.end(readFileSync(path.join(root, "test/fixtures/telegram-web-app.js")));
	res.setHeader("content-type", "text/html").end(readFileSync(path.join(root, "store/demo.html")));
});
const listen = port => new Promise((done, fail) => { server.once("error", fail); server.listen(port, done); });
await listen(3000).catch(() => listen(0));
const origin = `http://localhost:${server.address().port}`;

const shoot = async lang => {
	const t = (ru, en) => lang === "ru" ? ru : en;
	const out = path.join(import.meta.dirname, "images", lang);
	mkdirSync(out, { recursive: true });
	const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "shots-")), {
		channel: "chromium", headless: true, viewport: { width: 1280, height: 800 }, env: { ...process.env, LANGUAGE: lang },
		args: [`--lang=${lang}`, `--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
	});
	const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker");
	const user = { id: 99281932, first_name: t("Аня", "Alex"), last_name: "", username: "alex", language_code: lang, is_premium: true, photo_url: "" };
	const scene = async (file, settings, act) => {
		await worker.evaluate(o => chrome.storage.local.set(o), {
			[`settings:${origin}`]: { startMode: "expanded", lang: t("ru-RU", "en-US"), botName: "Bean & Go", botUsername: "bean_and_go_bot", user, ...settings },
		});
		const page = await ctx.newPage();
		await page.goto(`${worker.url().replace("background.js", "emulator.html")}?url=${encodeURIComponent(origin)}`);
		const app = await (await page.waitForSelector("iframe")).contentFrame();
		await app.waitForFunction(() => document.querySelectorAll("li").length === 4);
		await page.waitForTimeout(500);
		await act(page, app);
		await page.waitForTimeout(400);
		await page.screenshot({ path: path.join(out, `${file}.png`) });
		await page.close();
	};
	const tab = (page, name) => page.getByRole("tab", { name, exact: true }).click();
	const night = { autoScheme: false, scheme: "dark" }, link = { launchMode: "direct", startParam: "promo_42" };

	await scene("1-console", {}, async page => {
		const input = page.getByLabel(t("Команда", "Command"));
		await input.fill("Telegram.WebApp.initDataUnsafe.user");
		await input.press("Escape");
		await input.press("Enter");
		await page.waitForTimeout(300);
		await input.pressSequentially("Telegram.WebApp.show");
	});
	await scene("2-popup", { device: "galaxya34", platform: "android", navigation: "buttons", ...link }, page =>
		page.getByTestId("device").getByRole("button", { name: /\$7\.50/ }).click());
	await scene("3-keyboard", { device: "pixel8", platform: "android", ...night }, async (page, app) => {
		// Сначала вкладка: щелчок по панели уводит фокус, и клавиатура прячется
		await tab(page, t("Устройство", "Device"));
		// Экран уменьшен через transform, и Playwright в таком фрейме промахивается: считаем координаты сами
		const frame = await page.locator("iframe").boundingBox();
		const at = await app.evaluate(() => { const r = document.querySelector("input").getBoundingClientRect(); return [(r.x + r.width / 2) / innerWidth, (r.y + r.height / 2) / innerHeight]; });
		await page.mouse.click(frame.x + at[0] * frame.width, frame.y + at[1] * frame.height);
		await page.getByRole("group", { name: t("Клавиатура", "Keyboard") }).waitFor();
	});
	await scene("4-initdata", { ...night, ...link }, page => tab(page, "initData"));
	await scene("5-data", {
		serverless: [{ name: "getMenu", ok: true, text: '{\n  "drinks": 12\n}' }, { name: "pay", ok: false, text: '{ "error_code": 402, "description": "Card declined" }' }],
	}, async page => {
		await tab(page, t("Данные", "Data"));
		await page.getByRole("heading", { name: "Serverless" }).evaluate(e => e.scrollIntoView({ block: "start" }));
	});

	if (lang === "en") {
		const page = await ctx.newPage();
		await page.setViewportSize({ width: 440, height: 280 });
		const icon = readFileSync(path.join(root, "images/icon.svg"), "utf8").replace("<svg ", '<svg width="150" height="150" ');
		await page.setContent(`<body style="margin:0;height:280px;display:flex;align-items:center;gap:26px;padding:0 34px;box-sizing:border-box;background:linear-gradient(135deg,#2e1065,#6d28d9 60%,#db2777);color:#fff;font:700 29px/1.15 system-ui">
			<div style="flex:none;width:150px;height:150px">${icon}</div><div><div style="font:400 17px/1.4 system-ui;opacity:.85;margin-bottom:6px">Unofficial Telegram</div>Mini App Emulator</div>`);
		await page.screenshot({ path: path.join(import.meta.dirname, "images/promo-440x280.png") });
	}
	await ctx.close();
};
await Promise.all(["en", "ru"].map(shoot));
server.close();
server.closeAllConnections();
