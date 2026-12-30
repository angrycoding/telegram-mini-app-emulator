import { RU } from "./i18n";

/**
 * Языки, на которые переводят Telegram: https://translations.telegram.org, список на 2026-12-30.
 * Готового API у списка нет. Сверить с сайтом: yarn check:languages
 */
export const TELEGRAM_LANGS = [
	"en", "af", "sq", "am", "ar", "hy", "az", "eu", "be", "bn", "bs", "bg", "my", "ca", "zh-hans", "zh-hant", "hr", "cs", "da", "nl", "eo", "et", "fil", "fi", "fr", "gl", "ka", "de", "el", "gu",
	"he", "hi", "hu", "id", "ga", "it", "ja", "kn", "kk", "km", "ko", "ku", "ckb", "ky", "lv", "lt", "ms", "ml", "mt", "mr", "mn", "ne", "nb", "or", "ps", "fa", "pl", "pt-br", "pt-pt", "pa",
	"ro", "ru", "sr", "si", "sk", "sl", "es", "sw", "sv", "tg", "ta", "te", "th", "tr", "tk", "uk", "ur", "uz", "vi",
];
/** Их ставим в начало списка */
const COMMON = ["ru", "en", "uk", "be", "kk", "uz", "es", "pt-br", "de", "fr", "it", "tr", "ar", "fa", "id", "hi", "zh-hans", "ja", "ko"];

const ui = RU ? "ru" : "en";
const names = new Intl.DisplayNames(ui, { type: "language" }), regionNames = new Intl.DisplayNames(ui, { type: "region" });
/** Из тестов язык приходит любой строкой, и опечатка не должна ронять панель */
const valid = (locale: string) => { try { return !!new Intl.Locale(locale); } catch { return false; } };
const scriptOf = (locale: string) => new Intl.Locale(locale).maximize().script;

/** Код Telegram → язык системы с главным регионом: de → de-DE */
export const localeOf = (code: string) => {
	if (!valid(code)) return code;
	const { language, region } = new Intl.Locale(code).maximize();
	return region && /^[A-Z]{2}$/.test(region) ? `${language}-${region}` : language;
};

/** Язык системы → код Telegram: он без региона, кроме португальского и китайского */
export const telegramLang = (locale: string) => {
	if (!locale) return ui;
	if (!valid(locale)) return locale;
	const { language, region } = new Intl.Locale(locale);
	if (language === "pt") return !region || region === "BR" ? "pt-br" : "pt-pt";
	if (language === "zh") return scriptOf(locale) === "Hant" ? "zh-hant" : "zh-hans";
	return language;
};

const option = (code: string): [string, string] => [localeOf(code), `${names.of(code)} (${code})`];
export const COMMON_OPTIONS = COMMON.map(option);
export const OTHER_OPTIONS = TELEGRAM_LANGS.filter(code => !COMMON.includes(code)).map(option).sort((a, b) => a[1].localeCompare(b[1], ui));

/** Умеет ли браузер писать даты и числа на этом языке */
export const formats = (locale: string) => !locale || valid(locale) && Intl.DateTimeFormat.supportedLocalesOf(locale).length > 0;

const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"], codes = letters.flatMap(a => letters.map(b => a + b));
const cache = new Map<string, [string, string][]>();
/** Регионы языка. Списка у браузера нет, поэтому спрашиваем про каждый код страны: незнакомый он отбрасывает */
export const regionOptions = (locale: string) => {
	if (!valid(locale)) return [];
	const code = telegramLang(locale), main = localeOf(code), { language } = new Intl.Locale(main);
	let options = cache.get(code);
	if (!options) {
		const known = codes.map(region => `${language}-${region}`)
			.filter(l => l === main || new Intl.DateTimeFormat(l).resolvedOptions().locale === l && telegramLang(l) === code);
		options = known.filter(l => l !== language).map((l): [string, string] => [l, `${regionNames.of(l.split("-")[1])} (${l})`]).sort((a, b) => a[1].localeCompare(b[1], ui));
		cache.set(code, options);
	}
	return options.some(([l]) => l === locale) ? options : [[locale, locale] as [string, string], ...options];
};
