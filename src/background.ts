const EMULATOR = chrome.runtime.getURL("emulator.html");

const isEmulator = (url?: string) => !!url?.startsWith(EMULATOR);

/** Адреса чужих вкладок расширению не видны, поэтому ищем среди собственных страниц */
const emulatorIn = async (tabId: number) =>
	(await chrome.runtime.getContexts({ contextTypes: ["TAB" as chrome.runtime.ContextType], tabIds: [tabId] })).some(c => isEmulator(c.documentUrl));

const syncIcon = async (tabId: number, on: boolean) => {
	const name = on ? "icon-exit" : "icon";
	try {
		await chrome.action.setIcon({ tabId, path: { 16: `images/${name}-16.png`, 32: `images/${name}-32.png` } });
		await chrome.action.setTitle({ tabId, title: chrome.i18n.getMessage(on ? "exit" : "open") });
	} catch {
		// вкладку успели закрыть
	}
};

// Правила сетевых заголовков эмулятор ставит на свою вкладку сам (см. network.ts);
// здесь они снимаются, когда вкладка перестаёт быть эмулятором.
const dropRules = async (tabId: number) => {
	const rules = await chrome.declarativeNetRequest.getSessionRules();
	const removeRuleIds = rules.filter(r => r.condition.tabIds?.includes(tabId)).map(r => r.id);
	if (removeRuleIds.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds });
};

// Раньше токены лежали на диске вместе с настройками: переносим их в память браузера
chrome.runtime.onInstalled.addListener(async () => {
	for (const [key, value] of Object.entries(await chrome.storage.local.get(null)) as [string, any][]) {
		if (!key.startsWith("settings:") || !(value?.botToken || value?.webhookSecret)) continue;
		const { botToken = "", webhookSecret = "", ...rest } = value;
		await chrome.storage.session.set({ [key.replace("settings:", "secret:")]: { botToken, webhookSecret } });
		await chrome.storage.local.set({ [key]: rest });
	}
});

// Эмулятор сам перезагрузил расширение после обновления: возвращаем его вкладку
chrome.storage.local.get("reopen").then(async ({ reopen }) => {
	if (typeof reopen !== "string") return;
	await chrome.storage.local.remove("reopen");
	if (isEmulator(reopen)) await chrome.tabs.create({ url: reopen });
});

chrome.action.onClicked.addListener(async (tab) => {
	if (!tab.id) return;
	if (isEmulator(tab.url)) {
		const url = new URL(tab.url!).searchParams.get("url");
		await chrome.tabs.update(tab.id, { url: url || "chrome://newtab" });
	} else if (tab.url && /^https?:/.test(tab.url)) {
		await chrome.tabs.update(tab.id, { url: `${EMULATOR}?url=${encodeURIComponent(tab.url)}` });
	} else {
		await chrome.tabs.create({ url: EMULATOR });
	}
});

chrome.tabs.onUpdated.addListener(async (tabId, change) => {
	if (change.status !== "complete") return;
	const on = await emulatorIn(tabId);
	syncIcon(tabId, on);
	if (!on) dropRules(tabId);
});
chrome.tabs.onRemoved.addListener(dropRules);

export { }
