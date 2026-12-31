import { chromium, expect, test as base } from "@playwright/test";
import { rmSync } from "node:fs";
import { SetupError, capture, launch, openApp, tempDir } from "./emulator.js";

export { expect };

const homes = new WeakMap();

class Telegram {
	#baseURL;
	#home;
	#user;
	#invite;
	constructor(page, baseURL, invite, user) {
		this.#invite = invite;
		this.#user = user;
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

	async #host(run, arg) {
		if (!this.page.url().startsWith(this.#home)) throw new Error("The emulator is not open yet: call telegram.open() first.");
		return this.page.evaluate(run, arg);
	}

	async open(url = "/", options = {}) {
		let target;
		try {
			target = new URL(url, this.#baseURL).href;
		} catch {
			throw new SetupError(`Cannot open "${url}": set use.baseURL in playwright.config, for example "http://localhost:5173", or pass a full address.`);
		}
		await openApp(this.page, this.#home, target, this.#user ? { ...options, user: { ...this.#user, ...options.user } } : options);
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

	/** Нажимает как человек: кнопка меню, потом «Настройки». Подписи зависят от языка, поэтому ищем не по тексту */
	async openSettings() {
		await this.#host(() => {
			if (window.telegramEmulator.host.rt.minimized) throw new Error("The app is minimized, its menu is not on the screen: call telegram.restore() first.");
		});
		try {
			await this.page.waitForFunction(() => window.telegramEmulator.host.rt.settingsButton, undefined, { timeout: 5000 });
		} catch {
			throw new Error("The app is not showing Settings in Telegram's menu, so there is nothing to press. It appears after Telegram.WebApp.SettingsButton.show().");
		}
		const settings = this.page.locator('[data-telegram="settings"]');
		if (!await settings.isVisible()) await this.page.locator('[data-telegram="menu"]').click();
		await settings.click();
	}

	/** Второй телефон: свой браузер, поэтому хранилище и cookie с первым не общие */
	async anotherUser(user) { return this.#invite(user); }

	async minimize({ sleep = false } = {}) {
		if (![true, false, "silent"].includes(sleep)) throw new Error(`Unknown sleep "${sleep}". Use true or "silent".`);
		await this.#host(value => {
			const { host } = window.telegramEmulator;
			if (!host.rt.open) throw new Error("There is nothing to minimize: call telegram.open() first.");
			return host.setMinimized(true, value);
		}, sleep === true ? "cut" : sleep || "");
	}

	async restore() {
		await this.#host(() => window.telegramEmulator.host.setMinimized(false));
		// Пока приложение выезжает, нажатия до него не доходят
		await this.page.locator('iframe[title="Mini App"]').evaluate(async frame => {
			await new Promise(requestAnimationFrame);
			const moving = document.getAnimations().filter(a => a.effect?.target?.contains(frame));
			await Promise.allSettled(moving.map(a => a.finished));
		});
	}

	async setNetwork(network) {
		if (!["online", "slow", "offline"].includes(network)) throw new Error(`Unknown network "${network}". Use online, slow or offline.`);
		await this.#host(value => window.telegramEmulator.host.setNetwork(value), network);
	}

	async setOffline(on = true) { await this.setNetwork(on ? "offline" : "online"); }

	async swipe(target, direction, { distance = 200, flick = false, position } = {}) {
		const [dx, dy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[direction] ?? [];
		if (dx === undefined) throw new Error(`Unknown direction "${direction}". Use up, down, left or right.`);
		// После fill() экранная клавиатура ещё выезжает, и элемент сдвинется
		let was = "";
		for (const end = Date.now() + 1000; Date.now() < end; await this.page.waitForTimeout(80)) {
			const now = JSON.stringify(await target.boundingBox());
			if (now === was) break;
			was = now;
		}
		// hover ждёт, пока элемент остановится и его ничто не закрывает
		await target.hover({ position });
		const box = await target.boundingBox(), { mouse } = this.page;
		const x = box.x + (position?.x ?? box.width / 2), y = box.y + (position?.y ?? box.height / 2);
		// За краем приложения браузер отдаёт события уже не ему, и отпускание пальца потерялось бы
		const room = await this.page.evaluate(([x, y, dx, dy, distance]) => {
			const start = document.elementFromPoint(x, y), phone = document.querySelector('[data-testid="device"]').getBoundingClientRect();
			const inside = (px, py) => start?.tagName === "IFRAME" ? document.elementFromPoint(px, py) === start
				: px >= phone.left && px < phone.right && py >= phone.top && py < phone.bottom;
			for (let d = 1; d <= distance; d++) if (!inside(x + dx * d, y + dy * d)) return Math.max(0, d - 2);
			return distance;
		}, [x, y, dx, dy, distance]);
		if (room < 1) throw new Error(`There is no room to swipe ${direction}: the element is at the edge of the app. Pass position to start further from the edge.`);
		if (room < distance) console.warn(`swipe ${direction}: the finger stopped at the edge of the app after ${Math.round(room)} of ${distance} pixels.`);
		distance = room;
		const steps = flick ? 4 : 20, moves = [];
		await mouse.down();
		for (let i = 1; i <= steps; i++) {
			// Не ждём ответа браузера: на медленной машине резкий смах стал бы медленным
			moves.push(mouse.move(x + dx * distance * i / steps, y + dy * distance * i / steps));
			await new Promise(done => setTimeout(done, flick ? 10 : 16));
			if (!flick) await moves.at(-1);
		}
		// Палец замер: скорость нулевая, и приложение не примет это за смах
		if (!flick) await this.page.waitForTimeout(150);
		moves.push(mouse.up());
		await Promise.all(moves);
	}

	async screenshot(options) { return capture(this.page, options); }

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
		// Дождаться конца выезда
		await this.keyboard.evaluate(el => Promise.allSettled(el.getAnimations().map(a => a.finished)));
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
	telegram: async ({ page, baseURL, headless, launchOptions }, use) => {
		const others = [];
		const invite = async user => {
			const dir = tempDir(), other = { dir }, number = others.push(other);
			const { context, home } = await launch(chromium, dir, { ...launchOptions, headless });
			other.context = context;
			homes.set(context, home);
			const defaults = { id: 99281932 + number, first_name: "Friend", last_name: "", username: `friend${number}` };
			return new Telegram(context.pages()[0] ?? await context.newPage(), baseURL, invite, { ...defaults, ...user });
		};
		await use(new Telegram(page, baseURL, invite));
		await Promise.all(others.map(async ({ context, dir }) => {
			await context?.close();
			rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
		}));
	},
});
