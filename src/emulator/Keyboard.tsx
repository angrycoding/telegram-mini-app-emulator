import { CSSProperties, PointerEvent, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import Emoji from "./Emoji";
import { host } from "./host";
import { RU, tr } from "./i18n";
import styles from "./device.module.scss";

type Lang = "ru" | "en";
const LETTERS: Record<Lang, string[]> = {
	en: ["qwertyuiop", "asdfghjkl", "zxcvbnm"],
	ru: ["йцукенгшщзх", "фывапролджэ", "ячсмитьбю"],
};
const SYMBOLS = [
	["1234567890", "-/:;()$&@\"", ".,?!'"],
	["[]{}#%^*+=", "_\\|~<>€£¥•", ".,?!'"],
];
/** Буквы, которые на телефоне появляются при удержании */
const HOLD: Record<string, string> = { е: "ё", ь: "ъ" };
const SPACE: Record<Lang, string> = { ru: "Русский", en: "English" };
/** Подписи клавиши ввода берутся из enterkeyhint */
const ENTER: Record<Lang, Record<string, string>> = {
	ru: { "": "ввод", enter: "ввод", go: "перейти", search: "найти", send: "отпр.", done: "готово", next: "далее", previous: "назад" },
	en: { "": "return", enter: "return", go: "go", search: "search", send: "send", done: "done", next: "next", previous: "back" },
};
const ENTER_ANDROID: Record<string, string> = { "": "⏎", enter: "⏎", go: "→", search: "⌕", send: "➤", done: "✓", next: "⇥", previous: "⇤" };

const Key = ({ name, label, onPress, onHold, repeat, wide, className }: {
	name: string; label?: string; onPress: () => void; onHold?: () => void; repeat?: boolean; wide?: number; className?: string;
}) => {
	const timer = useRef(0);
	const held = useRef(false);
	const press = useRef(onPress);
	press.current = onPress;
	const stop = () => { clearTimeout(timer.current); clearInterval(timer.current); timer.current = 0; };
	useEffect(() => stop, []);
	const down = (e: PointerEvent) => {
		if (e.button) return;
		held.current = false;
		if (repeat) {
			press.current();
			held.current = true;
			timer.current = window.setTimeout(() => { timer.current = window.setInterval(() => press.current(), 60); }, 400);
		} else if (onHold) timer.current = window.setTimeout(() => { held.current = true; onHold(); }, 400);
	};
	return (
		<button type="button" tabIndex={-1} aria-label={name} className={className} style={wide ? { flex: wide } : undefined}
			onPointerDown={down} onPointerUp={stop} onPointerLeave={stop} onClick={() => { if (!held.current) onPress(); held.current = false; }}>
			{label ?? name}
		</button>
	);
};

const Keyboard = () => {
	const { settings: s, rt, layout: l } = host;
	const field = rt.field;
	const [lang, setLang] = useState<Lang>((s.lang ? s.lang.startsWith("ru") : RU) ? "ru" : "en");
	/** 0: буквы, 1 и 2: страницы символов */
	const [page, setPage] = useState(0);
	const [emoji, setEmoji] = useState(false);
	const [shift, setShift] = useState<"" | "once" | "lock">("");
	const lastShift = useRef(0);
	const android = s.platform === "android";
	const mode = field?.mode ?? "text";
	const latin = ["email", "url"].includes(mode);

	// Заглавная в начале предложения, как на телефоне
	useEffect(() => { setShift(v => v === "lock" ? v : field?.caps ? "once" : ""); }, [field]);
	useEffect(() => { setPage(0); setEmoji(false); if (latin) setLang("en"); }, [mode]);

	const type = (text: string) => { host.softKey(text); if (shift === "once") setShift(""); };
	const char = (c: string) => {
		const up = (v: string) => shift && !page ? v.toUpperCase() : v;
		return <Key key={c} name={up(c)} className={styles.letter} onPress={() => type(up(c))} onHold={HOLD[c] ? () => type(up(HOLD[c])) : undefined} />;
	};
	const special = clsx(styles.special);
	const erase = <Key name="Backspace" label="⌫" repeat wide={1.4} className={special} onPress={() => host.softKey("Backspace")} />;
	const hint = field?.enter ?? "";
	const enter = <Key name="Enter" label={android ? ENTER_ANDROID[hint] ?? "⏎" : ENTER[lang][hint] ?? ENTER[lang][""]} wide={android ? 1.5 : 2.2}
		className={clsx(styles.special, hint && hint !== "enter" && styles.go, android && styles.go)} onPress={() => host.softKey("Enter")} />;
	const hide = <Key name={tr("Скрыть клавиатуру")} label="⌄" className={special} onPress={() => host.hideKeyboard()} />;

	const abc = lang === "ru" ? "АБВ" : "ABC";
	const digits = ["numeric", "decimal", "tel"].includes(mode);
	const rows = page ? SYMBOLS[page - 1] : LETTERS[lang];
	const style: CSSProperties = { height: l.keyboard, paddingBottom: l.system.bottom + 4, paddingLeft: l.system.left + 3, paddingRight: l.system.right + 3 };
	return (
		// Нажатие на клавиши не должно забирать фокус у поля в приложении
		<div className={clsx(styles.keyboard, android && styles.gboard)} style={style} data-dark={s.scheme === "dark" || undefined}
			role="group" data-telegram="keyboard" aria-label={tr("Клавиатура")} onMouseDown={e => e.preventDefault()}>
			{digits ? <>
				{["123", "456", "789"].map(row => <div key={row}>{[...row].map(char)}</div>)}
				<div>{mode === "numeric" ? hide : char(mode === "tel" ? "+" : lang === "ru" ? "," : ".")}{char("0")}{erase}{mode !== "numeric" && hide}{android && enter}</div>
			</> : emoji ? <Emoji back={<Key name={abc} wide={1.4} className={special} onPress={() => setEmoji(false)} />} erase={erase} /> : <>
				<div>{[...rows[0]].map(char)}</div>
				<div className={!page && lang === "en" ? styles.inset : undefined}>{[...rows[1]].map(char)}</div>
				<div>
					{page ? <Key name={page === 1 ? "#+=" : "123"} wide={1.4} className={special} onPress={() => setPage(page === 1 ? 2 : 1)} />
						: <Key name="Shift" label={shift === "lock" ? "⇪" : "⇧"} wide={1.4} className={clsx(styles.special, shift && styles.on)} onPress={() => {
							const twice = Date.now() - lastShift.current < 350;
							lastShift.current = Date.now();
							setShift(twice ? "lock" : shift ? "" : "once");
						}} />}
					{[...rows[2]].map(char)}{erase}
				</div>
				<div>
					<Key name={page ? abc : android ? "?123" : "123"} wide={1.4} className={special} onPress={() => setPage(page ? 0 : 1)} />
					<Key name={tr("Раскладка")} label="🌐" className={special} onPress={() => { setLang(lang === "ru" ? "en" : "ru"); setPage(0); }} />
					{!latin && <Key name={tr("Эмодзи")} label="😊" className={special} onPress={() => setEmoji(true)} />}
					{latin && char(mode === "email" ? "@" : "/")}
					<Key name={tr("Пробел")} label={SPACE[lang]} wide={latin ? 3 : 3.5} onPress={() => type(" ")} />
					{latin && char(".")}
					{hide}{enter}
				</div>
			</>}
		</div>
	);
};

export default Keyboard;
