import { useEffect, useRef, useSyncExternalStore } from 'react';

export const app = window.Telegram?.WebApp;
/** In a plain browser the SDK loads too, but there is no client around it */
export const inTelegram = !!app && app.platform !== 'unknown';

export const lang = (app?.initDataUnsafe.user?.language_code ?? navigator.language).startsWith('ru') ? 'ru' : 'en';
export const tr = (en: string, ru: string) => (lang === 'ru' ? ru : en);

const since = (version: string) => inTelegram && app!.isVersionAtLeast(version);

export const haptic = {
	tap: () => since('6.1') && app!.HapticFeedback.selectionChanged(),
	done: () => since('6.1') && app!.HapticFeedback.notificationOccurred('success'),
};

/** Asks before something is lost. Resolves to true if the user agrees. */
export const confirmLoss = (message: string, action: string) =>
	new Promise<boolean>((resolve) => {
		if (!since('6.2')) return resolve(window.confirm(message));
		app!.showPopup(
			{ message, buttons: [{ id: 'yes', type: 'destructive', text: action }, { type: 'cancel' }] },
			(id) => resolve(id === 'yes'),
		);
	});

export const guardClosing = (on: boolean) => {
	if (!since('6.2')) return;
	if (on) app!.enableClosingConfirmation();
	else app!.disableClosingConfirmation();
};

/** Telegram cloud, or localStorage where there is none */
export const cloud = since('6.9')
	? {
			load: () =>
				new Promise<Record<string, string>>((resolve, reject) =>
					app!.CloudStorage.getKeys((error, keys) => {
						if (error) return reject(error);
						if (!keys?.length) return resolve({});
						app!.CloudStorage.getItems(keys, (failed, items) => (failed ? reject(failed) : resolve((items ?? {}) as Record<string, string>)));
					}),
				),
			save: (key: string, value: string) =>
				new Promise<void>((resolve, reject) => app!.CloudStorage.setItem(key, value, (error) => (error ? reject(error) : resolve()))),
			remove: (key: string) =>
				new Promise<void>((resolve, reject) => app!.CloudStorage.removeItem(key, (error) => (error ? reject(error) : resolve()))),
		}
	: {
			load: async () => ({ ...localStorage }) as Record<string, string>,
			save: async (key: string, value: string) => localStorage.setItem(key, value),
			remove: async (key: string) => localStorage.removeItem(key),
		};

// While a page slides away, two pages are mounted. The one mounted last owns the button.
export interface Action {
	text: string;
	enabled: boolean;
	run: () => void;
}
let owners: { action: Action }[] = [];
let current: Action | undefined;
const listeners = new Set<() => void>();

const syncButton = () => {
	const next = owners.at(-1)?.action;
	if (next === current) return;
	current = next;
	listeners.forEach((listener) => listener());
	if (!inTelegram) return;
	if (!next) return void app!.MainButton.hide();
	app!.MainButton.setParams({ text: next.text, is_active: next.enabled, is_visible: true });
};
if (inTelegram) app!.MainButton.onClick(() => current?.enabled && current.run());

export const useMainButton = (text: string, run: () => void, enabled = true) => {
	const owner = useRef<{ action: Action }>(null);
	const latest = useRef(run);
	latest.current = run;
	useEffect(() => {
		const action = { text, enabled, run: () => latest.current() };
		if (owner.current) owner.current.action = action;
		else owners.push((owner.current = { action }));
		syncButton();
	}, [text, enabled]);
	useEffect(
		() => () => {
			owners = owners.filter((item) => item !== owner.current);
			owner.current = null;
			syncButton();
		},
		[],
	);
};

export const useCurrentAction = () =>
	useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		() => current,
	);
