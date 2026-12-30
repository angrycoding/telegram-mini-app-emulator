#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { SetupError, launch, openApp, tempDir } from "./emulator.js";

const NAME = "telegram-mini-app-emulator";
const HELP = `Unofficial Telegram Mini App emulator

  npx ${NAME} --target http://localhost:5173
  npx ${NAME} create my-app

Options
  --target <url>       Address of your running app. Can be given without the flag
  --device <name>      iphone16pro, iphone14, iphonese, pixel8, galaxya34, pocox3pro,
                       galaxys8, tdesktop, macos, weba, webk
  --theme <name>       light or dark
  --language <code>    Language of the phone and the user, for example de-DE
  --bot-name <text>    Name in the header, "Test Bot" by default
  --start-param <text> Open as a direct link with ?startapp=<text>
  --screenshot <file>  Save a picture of the app and exit. Works without a display
  --fresh              Start without the saved settings and storage
  --version, --help

Commands
  create <folder>      Copy the starter app: React, Vite, glidestack and ready tests

Tests: import { test, expect } from "${NAME}/playwright"`;

const create = folder => {
	if (!folder) throw new SetupError(`Name the folder: npx ${NAME} create my-app`);
	const to = path.resolve(folder), from = path.join(import.meta.dirname, "../demo");
	if (existsSync(to) && readdirSync(to).length) throw new SetupError(`${to} is not empty. Choose another folder.`);
	const skip = ["node_modules", "dist", "test-results", "playwright-report", ".wrangler", "wrangler.jsonc"];
	cpSync(from, to, { recursive: true, filter: file => !skip.includes(path.relative(from, file)) });
	// npm leaves .gitignore out of packages
	writeFileSync(path.join(to, ".gitignore"), "node_modules\ndist\ntest-results\nplaywright-report\n");
	const file = path.join(to, "package.json"), manifest = JSON.parse(readFileSync(file, "utf8"));
	manifest.name = path.basename(to).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "mini-app";
	writeFileSync(file, JSON.stringify(manifest, null, "\t") + "\n");
	console.log(`Created ${to}\n\nNext:\n  cd ${folder}\n  npm install\n  npx playwright install chromium\n  npm test           # checks the app in the emulator\n  npm run emulator   # opens it on a phone screen`);
};

const loadPlaywright = async () => {
	try {
		return (await import("@playwright/test")).chromium;
	} catch (error) {
		if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
		throw new SetupError("Playwright is missing. Run: npm install -D @playwright/test");
	}
};

const installBrowser = () => {
	console.log("First run: downloading Chromium for the emulator. It happens once.\n");
	const playwright = path.join(path.dirname(createRequire(import.meta.url).resolve("@playwright/test/package.json")), "cli.js");
	if (spawnSync(process.execPath, [playwright, "install", "chromium"], { stdio: "inherit" }).status !== 0) throw new SetupError("Chromium was not installed. Try it by hand: npx playwright install chromium");
};

const main = async () => {
	let parsed;
	try {
		parsed = parseArgs({
			allowPositionals: true,
			options: {
				target: { type: "string" }, device: { type: "string" }, theme: { type: "string" }, language: { type: "string" }, "start-param": { type: "string" }, "bot-name": { type: "string" },
				screenshot: { type: "string" }, fresh: { type: "boolean" }, version: { type: "boolean", short: "v" }, help: { type: "boolean", short: "h" },
			},
		});
	} catch (error) {
		throw new SetupError(`${error.message}\nSee all options: npx ${NAME} --help`);
	}
	const { values, positionals } = parsed;
	if (values.help) return console.log(HELP);
	if (values.version) return console.log(JSON.parse(readFileSync(path.join(import.meta.dirname, "../package.json"), "utf8")).version);
	if (positionals[0] === "create") return create(positionals[1]);

	const raw = values.target ?? positionals[0];
	if (!raw) throw new SetupError(`Tell the emulator where your app runs:\n  npx ${NAME} --target http://localhost:5173`);
	if (values.theme && !["light", "dark"].includes(values.theme)) throw new SetupError(`Unknown theme "${values.theme}". Use light or dark.`);
	let target;
	try {
		target = new URL(/^https?:\/\//.test(raw) ? raw : `http://${raw}`);
	} catch {
		throw new SetupError(`"${raw}" is not an address. Example: http://localhost:5173`);
	}

	const temporary = values.fresh || !!values.screenshot;
	const dir = temporary ? tempDir() : path.join(process.env.XDG_CACHE_HOME || path.join(homedir(), ".cache"), NAME, target.host.replace(/[^\w.-]/g, "_"));
	const chromium = await loadPlaywright();
	const options = values.screenshot ? { headless: true } : { headless: false, viewport: null };
	let session;
	const cleanUp = async () => {
		await session?.context.close().catch(() => { });
		if (temporary) rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
	};
	try {
		try {
			session = await launch(chromium, dir, options);
		} catch (error) {
			if (!error.missingBrowser) throw error;
			installBrowser();
			session = await launch(chromium, dir, options);
		}
		const { context, home } = session;
		const page = context.pages()[0] ?? await context.newPage();
		const closed = new Promise(done => context.once("close", done));
		await openApp(page, home, target.href, { device: values.device, theme: values.theme, language: values.language, startParam: values["start-param"], botName: values["bot-name"] });
		if (values.screenshot) {
			// Telegram covers the app until it calls ready() or finishes loading
			await page.getByTestId("splash").waitFor({ state: "detached", timeout: 20_000 })
				.catch(() => console.error("The app is still loading after 20 seconds, so the picture shows the loading screen. Does it call Telegram.WebApp.ready()?"));
			await page.waitForTimeout(1000);
			await page.locator('[data-testid="device"]').screenshot({ path: values.screenshot });
			return console.log(`Saved ${path.resolve(values.screenshot)}`);
		}
		console.log(`Emulator:  ${home}?url=${encodeURIComponent(target.href)}\nYour app:  ${target.href}\n
The emulator is open in a separate Chromium window; its address works only there.
  - Change the device, theme, language and launch data on the right.
  - The Console tab shows every call between your app and Telegram.
  - Restart in the toolbar reopens the app from scratch.
Write a test: import { test, expect } from "${NAME}/playwright"
Press Ctrl+C or close the window to stop.`);
		process.once("SIGINT", () => context.close());
		process.once("SIGTERM", () => context.close());
		await closed;
	} finally {
		await cleanUp();
	}
};

main().catch(error => {
	console.error(error instanceof SetupError ? `\n${error.message}` : error);
	process.exitCode = 1;
});
