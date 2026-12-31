// Shared by the command and the Playwright helper: starts Chromium with the emulator and opens an app in it
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

const DIST = path.join(import.meta.dirname, "../dist");
/** Fits every device at full size. In a scaled-down screen Playwright clicks miss the app */
export const VIEWPORT = { width: 1500, height: 1120 };

/** An error the user can fix: shown without a stack trace by the command */
export class SetupError extends Error {
	name = "SetupError";
}

export const tempDir = () => mkdtempSync(path.join(tmpdir(), "telegram-mini-app-emulator-"));

/** Browser profiles of the command and the copy of the SDK. Survives restarts */
export const CACHE = path.join(process.env.XDG_CACHE_HOME || path.join(homedir(), ".cache"), "telegram-mini-app-emulator");
const SDK_URL = "https://telegram.org/js/telegram-web-app.js", SDK_NAME = "telegram-web-app.js";
const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;

/**
 * Every test starts a clean browser, and each of them would download the SDK again. So a copy is kept on this computer:
 * it is renewed once a day, and without a connection the old one is used. The file belongs to Telegram, so it is not in the package.
 */
const sdkCopy = async () => {
	const file = path.join(CACHE, SDK_NAME);
	const age = existsSync(file) ? Date.now() - statSync(file).mtimeMs : Infinity;
	if (age < DAY) return file;
	try {
		const response = await fetch(SDK_URL, { signal: AbortSignal.timeout(5000) }), text = await response.text();
		// A login page of a public Wi-Fi also answers with 200
		if (!response.ok || !text.includes("TelegramWebviewProxy")) throw new Error(`HTTP ${response.status}`);
		mkdirSync(CACHE, { recursive: true });
		const fresh = `${file}.${process.pid}-${Math.random().toString(36).slice(2)}`;
		writeFileSync(fresh, text);
		try { renameSync(fresh, file); } catch (error) { rmSync(fresh, { force: true }); if (!existsSync(file)) throw error; }
		return file;
	} catch {
		if (age === Infinity) return;
		console.warn(`${SDK_URL} is not available, so a copy from ${statSync(file).mtime.toISOString().slice(0, 10)} is used.`);
		// Not every test has to wait for the same answer: the next attempt is in 10 minutes
		try { utimesSync(file, new Date(), new Date(Date.now() - DAY + 10 * MINUTE)); } catch { }
		return file;
	}
};

/** The published extension asks for access to each site. Here the user has already named the site, so it is granted up front */
const copyExtension = (to, sdk) => {
	if (!existsSync(path.join(DIST, "manifest.json"))) throw new SetupError("The emulator is not built: dist/ is missing. Working from the source code? Run its build script first.");
	rmSync(to, { recursive: true, force: true });
	cpSync(DIST, to, { recursive: true });
	const file = path.join(to, "manifest.json"), manifest = JSON.parse(readFileSync(file, "utf8"));
	manifest.host_permissions = ["http://*/*", "https://*/*"];
	delete manifest.optional_host_permissions;
	if (sdk) {
		cpSync(sdk, path.join(to, SDK_NAME));
		manifest.web_accessible_resources.push({ resources: [SDK_NAME], matches: ["http://*/*", "https://*/*"] });
		manifest.declarative_net_request = { rule_resources: [{ id: "sdk", enabled: true, path: "sdk.json" }] };
		writeFileSync(path.join(to, "sdk.json"), JSON.stringify([{
			id: 1, action: { type: "redirect", redirect: { extensionPath: `/${SDK_NAME}` } },
			condition: { urlFilter: `|${SDK_URL}`, resourceTypes: ["script"] },
		}]));
	}
	writeFileSync(file, JSON.stringify(manifest));
};

/** dir keeps the browser profile, so the app's data survives while dir does */
export const launch = async (chromium, dir, options = {}) => {
	const extension = path.join(dir, "extension"), profile = path.join(dir, "profile");
	mkdirSync(profile, { recursive: true });
	copyExtension(extension, await sdkCopy());
	let context;
	try {
		context = await chromium.launchPersistentContext(profile, {
			viewport: VIEWPORT, ...options,
			// The default headless build of Playwright cannot run extensions, the full Chromium can
			channel: "chromium",
			env: { ...process.env, LANGUAGE: "en", ...options.env },
			args: ["--lang=en-US", `--disable-extensions-except=${extension}`, `--load-extension=${extension}`, ...(options.args ?? [])],
		});
	} catch (error) {
		const text = String(error?.message ?? error);
		if (/Executable doesn't exist|is not found at/.test(text)) throw Object.assign(new SetupError("Chromium for Playwright is not installed. Run: npx playwright install chromium"), { missingBrowser: true });
		if (/missing dependencies|error while loading shared libraries/i.test(text)) throw new SetupError("Chromium needs system libraries that are missing here. Run: npx playwright install --with-deps chromium");
		if (/Missing X server|\$DISPLAY/.test(text)) throw new SetupError("There is no display to open a window on. Run it headless: add --screenshot app.png to the command, or use the Playwright helper.");
		if (/ProcessSingleton|profile (appears to be|is already) in use|existing browser session/i.test(text)) throw new SetupError("The emulator is already open for this app. Close its window, or add --fresh to start a separate one.");
		throw error;
	}
	const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
	return { context, home: worker.url().replace("background.js", "emulator.html") };
};

const reach = async url => {
	try {
		await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
	} catch (error) {
		const code = error.cause?.code ?? error.name;
		// A self-signed certificate still means that something answers
		if (/CERT|SELF_SIGNED|TLS|SSL/i.test(code)) return;
		throw new SetupError(`Nothing answers at ${url} (${code}). Start your app first, for example with "npm run dev", and check the port.`);
	}
};

const SETTINGS = { device: "device", language: "lang", version: "version", botName: "botName", botToken: "botToken" };

/** Opens the app the way Telegram does and waits until its SDK has connected */
export const openApp = async (page, home, url, options = {}, timeout = 15_000) => {
	await reach(url);
	// Scripts of the page that have not arrived, and why
	const scripts = new Map();
	let sdkFailed;
	const sdkLost = new Promise(done => { sdkFailed = done; });
	const isSdk = request => /telegram-web-app\.js/.test(request.url());
	const listeners = {
		request: request => request.resourceType() === "script" && scripts.set(request, "no answer"),
		requestfinished: request => scripts.delete(request),
		requestfailed: request => {
			if (!scripts.has(request)) return;
			scripts.set(request, request.failure()?.errorText ?? "failed");
			// The app may have a spare address for it, so not at once
			if (isSdk(request)) setTimeout(sdkFailed, 3000).unref();
		},
	};
	for (const [event, listener] of Object.entries(listeners)) page.on(event, listener);
	if (!page.url().startsWith(home)) await page.goto(home);
	await page.evaluate(async ({ url, options, names }) => {
		const { host, devices, telegramLang } = window.telegramEmulator;
		if (options.device && !Object.hasOwn(devices, options.device)) throw new Error(`Unknown device "${options.device}". Use one of: ${Object.keys(devices).join(", ")}`);
		const key = `settings:${new URL(url).origin}`;
		const saved = (await chrome.storage.local.get(key))[key];
		const patch = { startMode: "expanded", lang: "en-US", ...saved };
		for (const [option, name] of Object.entries(names)) if (options[option] !== undefined) patch[name] = options[option];
		if (options.device) patch.platform = devices[options.device].platform;
		if (options.mode) patch.startMode = options.mode;
		if (options.theme) Object.assign(patch, { autoScheme: false, scheme: options.theme });
		if (options.startParam !== undefined) Object.assign(patch, { startParam: options.startParam, launchMode: "direct" });
		// As in the panel, the phone's language is also the user's, unless the caller names another
		const spoken = options.language !== undefined && { language_code: telegramLang(options.language) };
		if (spoken || options.user) patch.user = { ...host.settings.user, ...saved?.user, ...spoken, ...options.user };
		// The settings of the app that is open now are written with a delay and must not come after ours
		host.flush();
		await chrome.storage.local.set({ [key]: patch });
		if (options.botToken !== undefined) await chrome.storage.session.set({ [key.replace("settings:", "secret:")]: { botToken: options.botToken, webhookSecret: "" } });
		host.insets = { safe: options.safeArea, content: options.contentSafeArea };
		host.haptics = options.haptics !== false;
		host.log = [];
		// A new launch starts with a connection, whatever the previous one ended with
		await host.setNetwork("online");
		await host.openUrl(url);
	}, { url, options, names: SETTINGS }).catch(error => {
		const known = /Unknown device .*/.exec(error.message);
		throw known ? new SetupError(known[0]) : error;
	});
	try {
		const connected = page.waitForFunction(() => window.telegramEmulator.host.rt.connected, undefined, { timeout });
		await Promise.race([connected, sdkLost.then(() => { connected.catch(() => { }); throw new Error("no SDK"); })]);
	} catch {
		const lost = [...scripts].filter(([request]) => !request.redirectedTo());
		const sdk = lost.find(([request]) => isSdk(request));
		if (sdk) throw new SetupError(`${url} opened, but the Telegram SDK did not load: ${sdk[0].url()} (${sdk[1]}). Check the internet connection and try again. `
			+ "The emulator keeps a copy of the SDK from telegram.org after the first download, and then works without it.");
		const errors = await page.evaluate(() => window.telegramEmulator.host.log.filter(e => e.level === "error").map(e => e.args?.map(a => a.v).join(" ")).filter(Boolean).slice(0, 3)).catch(() => []);
		for (const [request, reason] of lost) if (reason === "no answer") errors.push(`Still loading: ${request.url()}`);
		throw new SetupError(`${url} opened, but it never talked to Telegram. Check that the page loads the SDK before your code: `
			+ `<script src="https://telegram.org/js/telegram-web-app.js"></script>${errors.length ? `\nErrors on the page:\n  ${errors.join("\n  ")}` : ""}`);
	} finally {
		for (const [event, listener] of Object.entries(listeners)) page.off(event, listener);
	}
};

/**
 * A picture of the phone once it has stopped moving: the loading screen is gone and three frames in a row are the same.
 * Something that never stops, for example a counter, is photographed when the time runs out.
 * wait: false takes the picture at once, as the screen is at this moment.
 */
export const capture = async (page, { path: file, wait = true, timeout = 5000, loading = 20_000 } = {}) => {
	// Telegram covers the app until it calls ready() or finishes loading
	if (wait) await page.getByTestId("splash").waitFor({ state: "detached", timeout: loading })
		.catch(() => console.warn(`The app is still loading after ${loading / 1000} seconds, so the picture shows the loading screen. Does it call Telegram.WebApp.ready()?`));
	const shoot = () => page.getByTestId("device").screenshot({ animations: wait ? "disabled" : "allow", type: /\.jpe?g$/i.test(file ?? "") ? "jpeg" : "png" });
	const end = Date.now() + timeout;
	let picture = await shoot(), same = 1;
	while (wait && same < 3) {
		if (Date.now() > end) {
			console.warn(`The screen was still changing after ${timeout / 1000} seconds, so the picture shows it in motion.`);
			break;
		}
		await page.waitForTimeout(100);
		const next = await shoot();
		same = next.equals(picture) ? same + 1 : 1;
		picture = next;
	}
	if (file) {
		mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
		writeFileSync(file, picture);
	}
	return picture;
};
