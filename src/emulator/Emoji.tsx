import { ReactNode, useRef, useState } from "react";
import { host } from "./host";
import { tr } from "./i18n";
import styles from "./device.module.scss";

/** В каждой группе есть составные: флаги, семьи, оттенки кожи. Такая картинка это несколько символов, и приложения на них ломаются */
const GROUPS: [icon: string, name: Parameters<typeof tr>[0], emoji: string][] = [
	["😀", "Смайлы", "😀 😃 😄 😁 😅 😂 🤣 😊 😇 🙂 🙃 😉 😍 🥰 😘 😋 😜 🤪 🤗 🤔 🤨 😐 😏 🙄 😬 😴 🤒 🤯 🥳 😎 🤓 😕 😮 😳 🥺 😢 😭 😱 😡 🤬 💩 🤡 👻 👽 🤖 😮‍💨 ❤️‍🔥"],
	["👍", "Люди и жесты", "👍 👎 👌 ✌️ 🤞 🤟 👋 👏 🙌 🙏 🤝 💪 👀 👍🏻 👍🏽 👍🏿 👋🏼 🙏🏾 👶 👩 👨 🤷 🤦‍♀️ 👩‍💻 👨‍🚀 🧑🏽‍🎤 👨‍👩‍👧 👨‍👩‍👧‍👦 👩‍❤️‍👨"],
	["🐶", "Животные и природа", "🐶 🐱 🐭 🦊 🐻 🐼 🦁 🐸 🐵 🐔 🦄 🐝 🦋 🐢 🐙 🐻‍❄️ 🐕‍🦺 🌸 🌹 🌲 🌵 🍀 🌍 🌙 ⭐ ☀️ 🌧️ ⛄ 🔥 🌈"],
	["🍏", "Еда и напитки", "🍏 🍌 🍉 🍓 🍒 🥑 🍅 🌽 🍞 🧀 🍳 🍔 🍟 🍕 🌮 🍣 🍜 🍦 🍩 🎂 🍫 ☕ 🍵 🍺 🍷 🥂"],
	["⚽", "Занятия и вещи", "⚽ 🏀 🎾 🏆 🎮 🎲 🎸 🎧 🎬 🎨 🚗 🚲 ✈️ 🚀 🏠 🏖️ 🎁 🎉 🎈 📱 💻 📷 💡 📚 ✏️ 🔑 💰 💳"],
	["❤️", "Символы и флаги", "❤️ 🧡 💛 💚 💙 💜 🖤 💔 💯 ✅ ❌ ❓ ❗ ⚠️ ♻️ ➕ 🔔 💬 1️⃣ #️⃣ 🏁 🏳️‍🌈 🇺🇸 🇬🇧 🇩🇪 🇫🇷 🇪🇸 🇺🇦 🇰🇿 🇷🇺 🇧🇷 🇯🇵 🏴󠁧󠁢󠁥󠁮󠁧󠁿"],
];
const RECENT = "recentEmoji", KEEP = 16;
const readRecent = (): string[] => {
	try {
		const saved = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
		return Array.isArray(saved) ? saved.filter(e => typeof e === "string").slice(0, KEEP) : [];
	} catch { return []; }
};

const Emoji = ({ back, erase }: { back: ReactNode; erase: ReactNode }) => {
	// Пока панель открыта, недавние не переставляем: иначе эмодзи уезжают из-под пальца
	const [recent] = useState(readRecent);
	const list = useRef<HTMLDivElement>(null);
	const groups = [...(recent.length ? [["🕘", "Недавние", recent.join(" ")] as typeof GROUPS[number]] : []), ...GROUPS];
	const type = (emoji: string) => {
		host.softKey(emoji);
		localStorage.setItem(RECENT, JSON.stringify([emoji, ...readRecent().filter(e => e !== emoji)].slice(0, KEEP)));
	};
	return <>
		<div ref={list} className={styles.emoji}>
			{groups.map(([, name, emoji]) => (
				<section key={name} aria-label={tr(name)}>
					<h4>{tr(name)}</h4>
					{emoji.split(" ").map(e => <button key={e} type="button" tabIndex={-1} onClick={() => type(e)}>{e}</button>)}
				</section>
			))}
		</div>
		<div className={styles.emojiBar}>
			{back}
			{groups.map(([icon, name], i) => <button key={name} type="button" tabIndex={-1} title={tr(name)} aria-label={tr(name)}
				onClick={() => { list.current!.scrollTop = (list.current!.children[i] as HTMLElement).offsetTop; }}>{icon}</button>)}
			{erase}
		</div>
	</>;
};

export default Emoji;
