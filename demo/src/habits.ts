import { useSyncExternalStore } from 'react';
import { cloud, tr } from './telegram';

export interface Habit {
	id: string;
	name: string;
	emoji: string;
	color: string;
	/** Day numbers since 1970 in local time, ascending */
	days: number[];
}

export const COLORS = ['#e8590c', '#2f9e44', '#1c7ed6', '#9c36b5', '#e03170', '#0c8599'];
export const EMOJI = ['💧', '🏃', '📖', '🧘', '🥗', '😴', '💊', '🎸', '🧹', '✍️', '🐕', '🌱'];
export const IDEAS = [
	{ name: tr('Drink water', 'Пить воду'), emoji: '💧', color: '#1c7ed6' },
	{ name: tr('Go for a walk', 'Прогулка'), emoji: '🏃', color: '#2f9e44' },
	{ name: tr('Read 10 pages', 'Читать 10 страниц'), emoji: '📖', color: '#e8590c' },
];

const PREFIX = 'habit_';
/** A CloudStorage value holds 4096 characters, which is enough for more than a year of days */
const MAX_DAYS = 500;

let state: { habits: Habit[]; status: 'loading' | 'ready' | 'failed'; unsaved: boolean } = { habits: [], status: 'loading', unsaved: false };
const listeners = new Set<() => void>();
const set = (next: Partial<typeof state>) => {
	state = { ...state, ...next };
	listeners.forEach((listener) => listener());
};
export const useStore = () =>
	useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		() => state,
	);

const parse = (key: string, value: string): Habit[] => {
	try {
		const { name, emoji, color, days } = JSON.parse(value);
		return [{ id: key.slice(PREFIX.length), name, emoji, color, days }];
	} catch {
		return [];
	}
};

export const load = async () => {
	set({ status: 'loading' });
	try {
		const items = await cloud.load();
		const habits = Object.entries(items).flatMap(([key, value]) => (key.startsWith(PREFIX) ? parse(key, value) : []));
		set({ habits: habits.sort((a, b) => (a.id < b.id ? -1 : 1)), status: 'ready' });
	} catch {
		set({ status: 'failed' });
	}
};

const attempt = (work: Promise<void>) => work.then(() => set({ unsaved: false }), () => set({ unsaved: true }));

export const save = (habit: Habit) => {
	const known = state.habits.some((item) => item.id === habit.id);
	set({ habits: known ? state.habits.map((item) => (item.id === habit.id ? habit : item)) : [...state.habits, habit] });
	const { id, ...rest } = habit;
	return attempt(cloud.save(PREFIX + id, JSON.stringify({ ...rest, days: rest.days.slice(-MAX_DAYS) })));
};
export const remove = (id: string) => {
	set({ habits: state.habits.filter((item) => item.id !== id) });
	return attempt(cloud.remove(PREFIX + id));
};
/** Ids sort by creation time */
export const newId = () => Date.now().toString(36);

export const toggle = (habit: Habit, day: number) =>
	save({ ...habit, days: habit.days.includes(day) ? habit.days.filter((item) => item !== day) : [...habit.days, day].sort((a, b) => a - b) });

export const dayOf = (date: Date) => Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5);
export const today = () => dayOf(new Date());

/** Today may still be ahead, so an unbroken run up to yesterday counts too */
export const streak = (days: number[], now = today()) => {
	const done = new Set(days);
	let day = done.has(now) ? now : now - 1;
	let length = 0;
	while (done.has(day--)) length++;
	return length;
};
export const bestStreak = (days: number[]) => {
	let best = 0;
	let run = 0;
	days.forEach((day, index) => {
		run = days[index - 1] === day - 1 ? run + 1 : 1;
		best = Math.max(best, run);
	});
	return best;
};

const plural = new Intl.PluralRules('ru');
export const countDays = (n: number) =>
	`${n} ${tr(n === 1 ? 'day' : 'days', ({ one: 'день', few: 'дня' } as Record<string, string>)[plural.select(n)] ?? 'дней')}`;
