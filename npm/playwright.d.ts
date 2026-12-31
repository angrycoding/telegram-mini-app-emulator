import type { FrameLocator, Locator, Page, PlaywrightTestArgs, PlaywrightTestOptions, PlaywrightWorkerArgs, PlaywrightWorkerOptions, TestType } from "@playwright/test";

export { expect } from "@playwright/test";

export type DeviceName = "iphone16pro" | "iphone14" | "iphonese" | "pixel8" | "galaxya34" | "pocox3pro" | "galaxys8" | "tdesktop" | "macos" | "weba" | "webk";

export interface Insets {
	top?: number;
	bottom?: number;
	left?: number;
	right?: number;
}

export interface User {
	id?: number;
	first_name?: string;
	last_name?: string;
	username?: string;
	language_code?: string;
	is_premium?: boolean;
	photo_url?: string;
}

export interface SwipeOptions {
	/** Pixels. Default: 200 */
	distance?: number;
	/** true: a quick flick. Default: a slow drag that stops before the finger is lifted */
	flick?: boolean;
	/** Where to start inside the element. Default: its center */
	position?: { x: number; y: number };
}

export interface OpenOptions {
	/** Phone or desktop client. Default: iphone16pro */
	device?: DeviceName;
	/** Default: the color scheme of the browser */
	theme?: "light" | "dark";
	/** System language, for example "de-DE". Also sets user.language_code ("de"), unless you pass it in user. Default: en-US */
	language?: string;
	/** Mini Apps version, for example "7.0", to test an older Telegram */
	version?: string;
	/** Opens the app from a direct link with ?startapp= */
	startParam?: string;
	/** Default: expanded */
	mode?: "auto" | "compact" | "expanded" | "fullscreen";
	/** Fields of initDataUnsafe.user to change */
	user?: User;
	/** Name of the bot in the header. Telegram takes it from the bot, not from the page title */
	botName?: string;
	/** Signs initData, so that your backend accepts it. Use a test bot */
	botToken?: string;
	/** Replaces the insets of the device in Telegram.WebApp.safeAreaInset */
	safeArea?: Insets;
	/** Replaces Telegram.WebApp.contentSafeAreaInset */
	contentSafeArea?: Insets;
	/** false hides the label that shows vibration, for example "impact: light". Default: true */
	haptics?: boolean;
}

export interface TelegramEvent {
	from: "app" | "telegram";
	/** Protocol name, for example "web_app_open_popup" */
	name: string;
	data?: any;
}

export interface Telegram {
	/** The page of the emulator, with the phone and the developer panel */
	readonly page: Page;
	/** Your app. Find elements in it as on any page */
	readonly app: FrameLocator;
	/** The phone screen, handy for screenshots */
	readonly device: Locator;
	readonly mainButton: Locator;
	readonly secondaryButton: Locator;
	/** Exists only while the app shows it */
	readonly backButton: Locator;
	/** Telegram's popup, alert, confirm or permission request */
	readonly popup: Locator;
	readonly keyboard: Locator;

	/** Opens a path of baseURL or a full address. Opening again restarts the app and keeps its cloud storage */
	open(url?: string, options?: OpenOptions): Promise<FrameLocator>;
	/** Presses Telegram's Back button. Fails if the app does not show it */
	pressBack(): Promise<void>;
	/** Opens the "⋯" menu and presses Settings, in any language. Fails if the app does not show it with SettingsButton.show() */
	openSettings(): Promise<void>;
	/** Closes the app like the user does */
	close(): Promise<void>;
	/** A second phone with its own browser, storage and user, for games, chats and shared documents. Closed after the test */
	anotherUser(user?: User): Promise<Telegram>;
	/**
	 * Minimizes the app. With sleep, it behaves as when the phone suspends it: timers stop, requests and WebSockets are cut.
	 * "silent": the server is not told. It sees an open connection that no longer answers, and after restore() the app
	 * reconnects while the old connection still looks alive. The browser keeps answering WebSocket ping frames
	 */
	minimize(options?: { sleep?: boolean | "silent" }): Promise<void>;
	/** Opens the minimized app again and wakes it up */
	restore(): Promise<void>;
	/** "slow" makes every request of the app wait 2 seconds. open() turns the network back on */
	setNetwork(network: "online" | "slow" | "offline"): Promise<void>;
	/** Short for setNetwork("offline") and setNetwork("online") */
	setOffline(on?: boolean): Promise<void>;
	/** Drags with the mouse, starting from the element. At the edge of the app the finger stops and is lifted, with a warning in the output */
	swipe(target: Locator, direction: "up" | "down" | "left" | "right", options?: SwipeOptions): Promise<void>;
	/**
	 * Waits until the app has loaded and the screen has stopped changing, up to timeout (5 seconds by default).
	 * wait: false takes the picture at once, for example of a running countdown
	 */
	screenshot(options?: { path?: string; timeout?: number; wait?: boolean }): Promise<Buffer>;
	setTheme(theme: "light" | "dark" | "system"): Promise<void>;
	/** Turns the phone. If the app or the phone has locked the orientation, the app stays as it was, like on a real phone */
	setLandscape(on?: boolean): Promise<void>;
	/** Changes the insets and sends safeAreaChanged */
	setSafeArea(safe: Insets, content?: Insets): Promise<void>;
	/** Taps the field and waits for the on-screen keyboard. fill() and click() on a field open it too, but do not wait until the app has become shorter */
	openKeyboard(field: Locator): Promise<void>;
	closeKeyboard(): Promise<void>;
	/** Messages between the app and Telegram since open(), the last 500 */
	events(name?: string): Promise<TelegramEvent[]>;
}

export declare const test: TestType<PlaywrightTestArgs & PlaywrightTestOptions & { telegram: Telegram }, PlaywrightWorkerArgs & PlaywrightWorkerOptions>;
