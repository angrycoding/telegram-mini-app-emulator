import type { FrameLocator, Locator, Page, PlaywrightTestArgs, PlaywrightTestOptions, PlaywrightWorkerArgs, PlaywrightWorkerOptions, TestType } from "@playwright/test";

export { expect } from "@playwright/test";

export type DeviceName = "iphone16pro" | "iphone14" | "iphonese" | "pixel8" | "galaxya34" | "pocox3pro" | "galaxys8" | "tdesktop" | "macos" | "weba" | "webk";

export interface Insets {
	top?: number;
	bottom?: number;
	left?: number;
	right?: number;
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
	user?: { id?: number; first_name?: string; last_name?: string; username?: string; language_code?: string; is_premium?: boolean; photo_url?: string };
	/** Name of the bot in the header. Telegram takes it from the bot, not from the page title */
	botName?: string;
	/** Signs initData, so that your backend accepts it. Use a test bot */
	botToken?: string;
	/** Replaces the insets of the device in Telegram.WebApp.safeAreaInset */
	safeArea?: Insets;
	/** Replaces Telegram.WebApp.contentSafeAreaInset */
	contentSafeArea?: Insets;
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
	/** Closes the app like the user does */
	close(): Promise<void>;
	setTheme(theme: "light" | "dark" | "system"): Promise<void>;
	/** Turns the phone. If the app or the phone has locked the orientation, the app stays as it was, like on a real phone */
	setLandscape(on?: boolean): Promise<void>;
	/** Changes the insets and sends safeAreaChanged */
	setSafeArea(safe: Insets, content?: Insets): Promise<void>;
	/** Taps the field and waits for the on-screen keyboard */
	openKeyboard(field: Locator): Promise<void>;
	closeKeyboard(): Promise<void>;
	/** Messages between the app and Telegram since open(), the last 500 */
	events(name?: string): Promise<TelegramEvent[]>;
}

export declare const test: TestType<PlaywrightTestArgs & PlaywrightTestOptions & { telegram: Telegram }, PlaywrightWorkerArgs & PlaywrightWorkerOptions>;
