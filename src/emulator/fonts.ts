import type { PhoneFont } from "../fonts";

/** Какие символы есть в каждом файле: из index.css пакетов @fontsource-variable/roboto и inter 6.0.1 */
const RANGES: Record<string, Record<string, string>> = {
	roboto: {
		"latin": "U+0,U+D,U+20-7E,U+A0-FF,U+131,U+152-153,U+1FA-1FB,U+2BC,U+2C6,U+2DA,U+2DC,U+300-301,U+303,U+309,U+323,U+1EA0-1EA1,U+1EA4-1EAD,U+1EB8-1EB9,U+1EBE-1EC7,U+1ECC-1ECD,U+1ED0-1ED9,U+2002,U+2009,U+200B,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2032-2033,U+2039-203A,U+2044,U+20AC,U+2122,U+2212,U+FEFF,U+FFFD",
		"latin-ext": "U+0,U+D,U+20,U+A0,U+100-130,U+132-151,U+154-17F,U+18F,U+192,U+1A0-1A1,U+1AF-1B0,U+1F0,U+1FA-1FF,U+218-21B,U+237,U+259,U+2BC,U+2C7,U+2C9,U+2DD,U+2F3,U+300-301,U+303,U+309,U+323,U+1E00-1E01,U+1E3E-1E3F,U+1E80-1E85,U+1E9E,U+1EF2-1EF9,U+2020,U+20A3-20A4,U+20A6-20AB,U+20B1,U+20B9-20BA,U+20BC-20BD,U+20C1,U+2113",
		"cyrillic": "U+0,U+D,U+20,U+A0,U+301,U+400-45F,U+490-491,U+4B0-4B1,U+2116",
		"cyrillic-ext": "U+0,U+D,U+20,U+A0,U+460-486,U+488-48F,U+492-4AF,U+4B2-513",
	},
	inter: {
		"latin": "U+0,U+20-7E,U+A0-AC,U+AE-FF,U+131,U+152-153,U+1D5-1D8,U+1DB-1DC,U+1DE-1DF,U+1FA-1FB,U+22A-22D,U+2BB-2BC,U+2C6,U+2DA,U+2DC,U+300-304,U+308-30A,U+323,U+327,U+1E08-1E09,U+1E2E-1E2F,U+1E4C-1E4F,U+1EA0-1EA1,U+1EA4-1EAD,U+1EB8-1EB9,U+1EBE-1EC7,U+1ECC-1ECD,U+1ED0-1ED9,U+2002,U+2009,U+200B,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2032-2033,U+2039-203A,U+2044,U+20AC,U+2122,U+2191,U+2193,U+2212,U+FEFF",
		"latin-ext": "U+0,U+20,U+A0,U+100-130,U+132-148,U+14A-151,U+154-1C3,U+1C5-254,U+256-27B,U+27E-284,U+286-290,U+292-2A4,U+2A6-2BA,U+2BC-2C5,U+2C7-2CC,U+2CE-2D7,U+2DD-301,U+303-304,U+308-309,U+323,U+1D00,U+1D0D,U+1D1B,U+1D43,U+1D47-1D49,U+1D4D,U+1D4F-1D50,U+1D52,U+1D56-1D58,U+1D5B,U+1D62-1D65,U+1D9C,U+1DA0,U+1DBB,U+1DBF,U+1E00-1E9B,U+1E9D-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20AF,U+20B1-20B5,U+20B8-20BA,U+20BC-20BF,U+2113,U+2C7C,U+2C7F,U+A7FF",
		"cyrillic": "U+0,U+20,U+A0,U+301,U+400-45F,U+490-491,U+4B0-4B1,U+2116",
		"cyrillic-ext": "U+0,U+20,U+A0,U+460-479,U+480-48F,U+492-49D,U+4A0-4AF,U+4B2-4FF,U+52F,U+20B4,U+2DFF,U+A69F",
	},
};
const APPLE = ["system-ui", "-apple-system", "BlinkMacSystemFont", "ui-sans-serif"];
/** На Android всё это Roboto (fonts.xml), а шрифтов компьютера там нет */
const ANDROID = [...APPLE, "sans-serif", "Roboto", "Arial", "Helvetica", "Helvetica Neue", "Tahoma", "Verdana", "Segoe UI"];

const files = (name: string) => Object.entries(RANGES[name]).map(([subset, range]) => ({ url: chrome.runtime.getURL(`fonts/${name}-${subset}.woff2`), range }));

/** San Francisco есть только на Mac, распространять его Apple запрещает. На других компьютерах вместо него похожий Inter */
const realApple = /^Mac/.test(navigator.platform);
export const phoneFont = (platform: string): PhoneFont | undefined =>
	platform === "android" ? { files: files("roboto"), names: ANDROID } : platform === "ios" && !realApple ? { files: files("inter"), names: APPLE } : undefined;

/** Шрифты шапки и клавиатуры самого эмулятора */
export const FAMILY: Record<string, string> = { android: '"Phone Roboto", sans-serif', ios: realApple ? "system-ui" : '"Phone Inter", sans-serif' };
for (const [family, name] of [["Phone Roboto", "roboto"], ["Phone Inter", "inter"]])
	for (const { url, range } of files(name)) document.fonts.add(new FontFace(family, `url("${url}")`, { weight: "100 900", unicodeRange: range }));

/**
 * Без своего шрифта страница в Android WebView получает sans-serif, а Chrome на компьютере ставит шрифт с засечками.
 * Стиль пользователя слабее любого стиля приложения. На iOS по умолчанию Times, как и у Chrome
 */
export const applyDefaultFont = async (platform: string, tabId: number, frameId: number) => {
	if (!phoneFont(platform)) return;
	const root = platform === "android" ? "html, " : "";
	await chrome.scripting.insertCSS({ target: { tabId, frameIds: [frameId] }, origin: "USER", css: `${root}button, input, select { font-family: "system-ui"; }` });
};
