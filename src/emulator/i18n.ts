import { EN } from "./en";

/** Язык берём из самого Chrome: русский, если на русском браузер, иначе английский */
export const RU = /^ru\b/i.test(chrome.i18n.getUILanguage());
document.documentElement.lang = RU ? "ru" : "en";

/** Перевод. Новую строку пишем по-русски, без пары в en.ts проект не пройдёт проверку типов */
export const tr = (text: keyof typeof EN, ...args: unknown[]) =>
	(RU ? text : EN[text]).replace(/\{(\d)\}/g, (_, i) => String(args[i]));
