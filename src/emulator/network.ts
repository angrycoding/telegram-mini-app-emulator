import { isWeb, Platform } from "./presets";

type Rule = chrome.declarativeNetRequest.Rule;

const originsOf = (url: string) => { const { hostname } = new URL(url); return [`http://${hostname}/*`, `https://${hostname}/*`]; };
/** localhost разрешён сразу, остальные сайты Chrome открывает расширению только с согласия пользователя */
export const hasAccess = (url: string) => chrome.permissions.contains({ origins: originsOf(url) });
/** Вызывать только из обработчика нажатия */
export const requestAccess = (url: string) => chrome.permissions.request({ origins: originsOf(url) });

/**
 * Мост должен запуститься раньше скриптов приложения. Сработает он только на разрешённых сайтах
 * и только во фрейме эмулятора (см. начало bridge.ts).
 */
export const registerBridge = async () => {
	const scripts = ([["bridge", "MAIN"], ["frame", "ISOLATED"]] as const).map(([id, world]): chrome.scripting.RegisteredContentScript => ({
		id, js: [`${id}.js`], matches: ["http://*/*", "https://*/*"], allFrames: true, runAt: "document_start", world, persistAcrossSessions: false,
	}));
	const exists = (await chrome.scripting.getRegisteredContentScripts({ ids: ["bridge"] })).length > 0;
	// Обновление заставляет Chrome перечитать файл
	await (exists ? chrome.scripting.updateContentScripts(scripts) : chrome.scripting.registerContentScripts(scripts).catch(() => { /* успела другая вкладка */ }));
};

/**
 * Заголовки только для вкладки эмулятора. В нативных клиентах приложение открыто не во фрейме, поэтому запрет
 * на встраивание там не действует и мы его снимаем. Для Telegram Web он действует, и мы его оставляем.
 */
export const applyNetworkRules = async (platform: Platform, ua?: string, lang?: string) => {
	const tab = await chrome.tabs.getCurrent();
	if (!tab?.id) return;
	const tabIds = [tab.id];
	const old = (await chrome.declarativeNetRequest.getSessionRules()).filter(r => r.condition.tabIds?.includes(tabIds[0]) && r.action.type !== "block");
	// Случайная база: id вкладок доходят до int32, а правила других вкладок задевать нельзя
	const base = Math.floor(Math.random() * 2e9);
	const rules: Rule[] = [];
	const op = "remove" as chrome.declarativeNetRequest.HeaderOperation;
	const modify = "modifyHeaders" as chrome.declarativeNetRequest.RuleActionType;
	const types = (...t: string[]) => t as chrome.declarativeNetRequest.ResourceType[];

	if (!isWeb(platform)) {
		rules.push({
			id: base + 1,
			action: { type: modify, responseHeaders: [{ header: "x-frame-options", operation: op }] },
			condition: { tabIds, resourceTypes: types("sub_frame") },
		}, {
			id: base + 2,
			action: { type: modify, responseHeaders: [{ header: "content-security-policy", operation: op }] },
			// CSP без frame-ancestors не трогаем, чтобы она отлаживалась как есть
			condition: {
				tabIds, resourceTypes: types("sub_frame"),
				responseHeaders: [{ header: "content-security-policy", values: ["*frame-ancestors*"] }],
			} as Rule["condition"],
		});
	}
	if (ua) {
		rules.push({
			id: base + 3,
			action: { type: modify, requestHeaders: [{ header: "user-agent", operation: "set" as typeof op, value: ua }] },
			condition: { tabIds, resourceTypes: types("sub_frame", "script", "stylesheet", "image", "font", "xmlhttprequest", "media", "websocket", "other") },
		});
	}
	if (lang) {
		rules.push({
			id: base + 4,
			action: { type: modify, requestHeaders: [{ header: "accept-language", operation: "set" as typeof op, value: `${lang},${lang.split("-")[0]};q=0.9` }] },
			condition: { tabIds, resourceTypes: types("sub_frame", "script", "stylesheet", "image", "font", "xmlhttprequest", "media", "websocket", "other") },
		});
	}
	await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: old.map(r => r.id), addRules: rules });
};

/**
 * Нет интернета: картинки, скрипты и переходы. Запросы самого приложения обрывает мост (conditions.ts),
 * он работает и там, где у расширения нет доступа к сайту.
 */
export const applyOffline = async (offline: boolean) => {
	const tab = await chrome.tabs.getCurrent();
	if (!tab?.id) return;
	const tabIds = [tab.id], action = { type: "block" as chrome.declarativeNetRequest.RuleActionType };
	const old = (await chrome.declarativeNetRequest.getSessionRules()).filter(r => r.condition.tabIds?.includes(tabIds[0]) && r.action.type === "block");
	if (!offline && !old.length) return;
	const base = Math.floor(Math.random() * 2e9);
	const types = (...t: string[]) => t as chrome.declarativeNetRequest.ResourceType[];
	await chrome.declarativeNetRequest.updateSessionRules({
		removeRuleIds: old.map(r => r.id),
		addRules: offline ? [
			{ id: base + 1, action, condition: { tabIds, resourceTypes: types("sub_frame") } },
			// Сам эмулятор остаётся в сети: ему нужен Bot API
			{ id: base + 2, action, condition: { tabIds, excludedInitiatorDomains: [chrome.runtime.id], resourceTypes: types("script", "stylesheet", "image", "font", "xmlhttprequest", "media", "ping", "other") } },
		] : [],
	});
};
