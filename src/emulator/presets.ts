import { tr } from "./i18n";

export type Platform = "ios" | "android" | "tdesktop" | "macos" | "weba" | "webk";
export type Scheme = "light" | "dark";
export type Theme = Record<string, string>;

export interface Device {
	name: string;
	platform: Platform;
	width: number;
	height: number;
	/** Системные отступы в портретной ориентации */
	top: number;
	bottom: number;
	/** Как устройство представляется в User-Agent: производитель, модель, сборка, Android, SDK */
	ua?: [string, string, string, number, number];
}

export const DEVICES: Record<string, Device> = {
	iphone16pro: { name: "iPhone 16 Pro", platform: "ios", width: 402, height: 874, top: 62, bottom: 34 },
	iphone14: { name: "iPhone 14", platform: "ios", width: 390, height: 844, top: 47, bottom: 34 },
	iphonese: { name: "iPhone SE", platform: "ios", width: 375, height: 667, top: 20, bottom: 0 },
	pixel8: { name: "Pixel 8", platform: "android", width: 412, height: 915, top: 36, bottom: 24, ua: ["Google", "Pixel 8", "AP2A.240805.005", 14, 34] },
	galaxya34: { name: "Samsung Galaxy A34 5G", platform: "android", width: 360, height: 780, top: 30, bottom: 24, ua: ["Samsung", "SM-A346B", "UP1A.231005.007", 14, 34] },
	pocox3pro: { name: "Poco X3 Pro", platform: "android", width: 393, height: 873, top: 32, bottom: 24, ua: ["Xiaomi", "M2102J20SG", "TKQ1.221013.002", 13, 33] },
	galaxys8: { name: tr("Galaxy S8 (узкий)"), platform: "android", width: 360, height: 740, top: 24, bottom: 24, ua: ["Samsung", "SM-G950F", "PPR1.180610.011", 9, 28] },
	tdesktop: { name: "Telegram Desktop", platform: "tdesktop", width: 384, height: 694, top: 0, bottom: 0 },
	macos: { name: "Telegram macOS", platform: "macos", width: 400, height: 700, top: 0, bottom: 0 },
	weba: { name: "Telegram Web A", platform: "weba", width: 420, height: 690, top: 0, bottom: 0 },
	webk: { name: "Telegram Web K", platform: "webk", width: 420, height: 690, top: 0, bottom: 0 },
};

export const isMobile = (p: Platform) => p === "ios" || p === "android";
export const isWeb = (p: Platform) => p === "weba" || p === "webk";

export const userAgent = (device: string, p: Platform, performance: string): string | undefined => {
	if (p === "ios") return "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
	const chromeVersion = /Chrome\/(\d+)/.exec(navigator.userAgent)?.[1] ?? "130";
	const [maker, model, build, android, sdk] = DEVICES[device]?.ua ?? DEVICES.pixel8.ua!;
	if (p === "android") return `Mozilla/5.0 (Linux; Android ${android}; ${model} Build/${build}; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/${chromeVersion}.0.0.0 Mobile Safari/537.36 Telegram-Android/11.9.0 (${maker} ${model}; Android ${android}; SDK ${sdk}; ${performance})`;
	return undefined;
};

const IOS: Record<Scheme, Theme> = {
	light: {
		bg_color: "#ffffff", secondary_bg_color: "#efeff4", text_color: "#000000", hint_color: "#8e8e93",
		link_color: "#007aff", button_color: "#007aff", button_text_color: "#ffffff", header_bg_color: "#f8f8f8",
		bottom_bar_bg_color: "#f2f2f2", accent_text_color: "#007aff", section_bg_color: "#ffffff",
		section_header_text_color: "#6d6d72", section_separator_color: "#c8c7cc", subtitle_text_color: "#8e8e93",
		destructive_text_color: "#ff3b30",
	},
	dark: {
		bg_color: "#000000", secondary_bg_color: "#1c1c1d", text_color: "#ffffff", hint_color: "#98989e",
		link_color: "#3e88f7", button_color: "#3e88f7", button_text_color: "#ffffff", header_bg_color: "#1a1a1a",
		bottom_bar_bg_color: "#1d1d1d", accent_text_color: "#3e88f7", section_bg_color: "#2c2c2e",
		section_header_text_color: "#8d8e93", section_separator_color: "#545458", subtitle_text_color: "#98989e",
		destructive_text_color: "#eb5545",
	},
};

const ANDROID: Record<Scheme, Theme> = {
	light: {
		bg_color: "#ffffff", secondary_bg_color: "#f0f0f0", text_color: "#222222", hint_color: "#a8a8a8",
		link_color: "#2678b6", button_color: "#50a8eb", button_text_color: "#ffffff", header_bg_color: "#527da3",
		bottom_bar_bg_color: "#f0f0f0", accent_text_color: "#1c93e3", section_bg_color: "#ffffff",
		section_header_text_color: "#3a95d5", section_separator_color: "#d9d9d9", subtitle_text_color: "#82868a",
		destructive_text_color: "#cc2929",
	},
	dark: {
		bg_color: "#1d2733", secondary_bg_color: "#151e27", text_color: "#ffffff", hint_color: "#7d8b99",
		link_color: "#5eabe1", button_color: "#50a8eb", button_text_color: "#ffffff", header_bg_color: "#242d39",
		bottom_bar_bg_color: "#151e27", accent_text_color: "#64b5ef", section_bg_color: "#1d2733",
		section_header_text_color: "#79c4fc", section_separator_color: "#0d1218", subtitle_text_color: "#7b8790",
		destructive_text_color: "#ee686f",
	},
};

const DESKTOP: Record<Scheme, Theme> = {
	light: {
		bg_color: "#ffffff", secondary_bg_color: "#f1f1f1", text_color: "#000000", hint_color: "#999999",
		link_color: "#168acd", button_color: "#40a7e3", button_text_color: "#ffffff", header_bg_color: "#ffffff",
		bottom_bar_bg_color: "#ffffff", accent_text_color: "#168acd", section_bg_color: "#ffffff",
		section_header_text_color: "#168acd", section_separator_color: "#e7e7e7", subtitle_text_color: "#999999",
		destructive_text_color: "#d14e4e",
	},
	dark: {
		bg_color: "#17212b", secondary_bg_color: "#232e3c", text_color: "#f5f5f5", hint_color: "#708499",
		link_color: "#6ab3f3", button_color: "#5288c1", button_text_color: "#ffffff", header_bg_color: "#17212b",
		bottom_bar_bg_color: "#17212b", accent_text_color: "#6ab2f2", section_bg_color: "#17212b",
		section_header_text_color: "#6ab3f3", section_separator_color: "#111921", subtitle_text_color: "#708499",
		destructive_text_color: "#ec3942",
	},
};

export const themeFor = (p: Platform, scheme: Scheme): Theme =>
	(p === "ios" || p === "macos" ? IOS : p === "android" ? ANDROID : DESKTOP)[scheme];

export const VERSIONS = ["6.0", "6.1", "6.2", "6.4", "6.6", "6.7", "6.9", "6.10", "7.0", "7.2", "7.6", "7.7", "7.8", "7.10", "8.0", "9.0", "9.1", "9.5", "9.6", "10.1"];

export const versionAtLeast = (version: string, min: string) => {
	const a = version.split(".").map(Number), b = min.split(".").map(Number);
	return a[0] !== b[0] ? a[0] > b[0] : (a[1] ?? 0) >= (b[1] ?? 0);
};

const RELEASES: Record<string, string> = {
	"6.0": "close data_send expand open_link ready request_theme request_viewport setup_main_button setup_closing_behavior",
	"6.1": "open_tg_link open_invoice setup_back_button set_background_color set_header_color trigger_haptic_feedback",
	"6.2": "open_popup",
	"6.4": "close_scan_qr_popup open_scan_qr_popup read_text_from_clipboard",
	"6.6": "switch_inline_query",
	"6.9": "invoke_custom_method request_write_access request_phone",
	"6.10": "setup_settings_button",
	"7.2": "biometry_get_info biometry_open_settings biometry_request_access biometry_request_auth biometry_update_token",
	"7.7": "setup_swipe_behavior",
	"7.8": "share_to_story",
	"7.10": "setup_secondary_button set_bottom_bar_color",
	"8.0": "request_fullscreen exit_fullscreen request_safe_area request_content_safe_area toggle_orientation_lock add_to_home_screen check_home_screen set_emoji_status request_emoji_status_access request_file_download send_prepared_message check_location request_location open_location_settings start_accelerometer stop_accelerometer start_gyroscope stop_gyroscope start_device_orientation stop_device_orientation",
	"9.0": "device_storage_clear device_storage_get_key device_storage_save_key secure_storage_clear secure_storage_get_key secure_storage_restore_key secure_storage_save_key",
	"9.1": "hide_keyboard",
	"9.6": "request_chat",
};

/** Метод протокола → версия Mini Apps, в которой он появился */
export const METHOD_SINCE: Record<string, string> = Object.fromEntries(
	Object.entries(RELEASES).flatMap(([v, names]) => names.split(" ").map(n => [`web_app_${n}`, v])));
