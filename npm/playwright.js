import { chromium, expect, test as base } from "@playwright/test";
import { rmSync } from "node:fs";
import { SetupError, launch, openApp, tempDir } from "./emulator.js";

export { expect };

const homes = new WeakMap();

class Telegram {
	#baseURL;
	#home;
	constructor(page, baseURL) {
		this.page = page;
		this.#baseURL = baseURL;
		this.#home = homes.get(page.context());
		this.device = page.locator('[data-testid="device"]');
		this.app = page.frameLocator('iframe[title="Mini App"]');
		this.mainButton = page.locator('[data-event="main_button_pressed"]');
		this.secondaryButton = page.locator('[data-event="secondary_button_pressed"]');
		this.backButton = page.locator('[data-telegram="back"]');
		this.keyboard = page.locator('[data-telegram="keyboard"]');
		this.popup = this.device.getByRole("dialog");
	}

	#host(run, arg) { return this.page.evaluate(run, arg); }

	async open(url = "/", options = {}) {
		let target;
		try {
			target = new URL(url, this.#baseURL).href;
		} catch {
			throw new SetupError(`Cannot open "${url}": set use.baseURL in playwright.config, for example "http://localhost:5173", or pass a full address.`);
		}
		await openApp(this.page, this.#home, target, options);
		return this.app;
	}

	async pressBack() {
		try {
			await this.backButton.waitFor({ timeout: 5000 });
		} catch {
			throw new Error("The app is not showing Telegram's BackButton, so there is nothing to press. It appears after Telegram.WebApp.BackButton.show().");
		}
		await this.backButton.click();
	}

	async close() { await this.#host(() => window.telegramEmulator.host.requestClose()); }

	async setTheme(theme) { await this.#host(value => window.telegramEmulator.host.setTheme(value), theme); }

	/** Поворачивает сам телефон, поэтому закреплённый экран остаётся как был */
	async setLandscape(on = true) {
		await this.#host(value => {
			const { host } = window.telegramEmulator, { landscape, tilted } = host.settings;
			if ((landscape !== tilted) !== value) host.rotate();
		}, on);
	}

	async setSafeArea(safe, content) {
		await this.#host(insets => window.telegramEmulator.host.setInsets(insets), content ? { safe, content } : { safe });
	}

	async openKeyboard(field) {
		await field.click();
		try {
			await this.keyboard.waitFor({ timeout: 5000 });
		} catch {
			throw new Error("The keyboard did not open. It opens for a text field on a phone: check that the locator points to one and that the device is not a desktop or web client.");
		}
	}

	async closeKeyboard() {
		await this.#host(() => window.telegramEmulator.host.hideKeyboard());
		await this.keyboard.waitFor({ state: "hidden" });
	}

	async events(name) {
		const log = await this.#host(() => window.telegramEmulator.host.log.filter(e => e.dir === "in" || e.dir === "out").map(e => ({ from: e.dir === "out" ? "app" : "telegram", name: e.type, data: e.data })));
		return name ? log.filter(e => e.name === name) : log;
	}
}

export const test = base.extend({
	context: async ({ headless, launchOptions }, use) => {
		const dir = tempDir();
		const { context, home } = await launch(chromium, dir, { ...launchOptions, headless });
		homes.set(context, home);
		await use(context);
		await context.close();
		rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
	},
	page: async ({ context }, use) => use(context.pages()[0] ?? await context.newPage()),
	telegram: async ({ page, baseURL }, use) => use(new Telegram(page, baseURL)),
});
