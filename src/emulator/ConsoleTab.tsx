import { KeyboardEvent, memo, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import type { Value } from "../console";
import { docFor } from "./docs";
import { host, LogEntry } from "./host";
import styles from "./index.module.scss";
import { RU, tr } from "./i18n";

const short = (n: Value): string =>
	n.t === "str" ? JSON.stringify(n.v.length > 40 ? n.v.slice(0, 40) + "…" : n.v)
		: n.t === "arr" ? `Array(${n.v})` : n.t === "obj" ? (n.v === "Object" ? "{…}" : n.v) : n.t === "fn" ? "ƒ" : String(n.v).split("\n")[0].slice(0, 60);

const preview = (n: Value) => {
	const items = (n.k ?? []).slice(0, 5).map(([k, v]) => n.t === "arr" ? short(v) : `${k}: ${short(v)}`);
	if (n.cut || (n.k?.length ?? 0) > 5) items.push("…");
	return n.t === "arr" ? `(${n.v}) [${items.join(", ")}]` : `${n.v === "Object" ? "" : n.v + " "}{${items.join(", ")}}`;
};

/** Объекты раскрываются; содержимое рисуется только у открытых */
const Tree = ({ n, plain }: { n: Value; plain?: boolean }) => {
	const [open, setOpen] = useState(false);
	if (n.t === "obj" || n.t === "arr") {
		if (!n.k?.length) return <span>{preview(n)}</span>;
		return (
			<details className={styles.tree} onToggle={e => { e.stopPropagation(); setOpen(e.currentTarget.open); }}>
				<summary>{preview(n)}</summary>
				{open && <ul>
					{n.k.map(([k, v], i) => <li key={i}><b>{k}</b>: <Tree n={v} /></li>)}
					{n.cut && <li>{tr("… показано не всё")}</li>}
				</ul>}
			</details>
		);
	}
	return <span data-kind={n.t}>{n.t === "str" && !plain ? JSON.stringify(n.v) : String(n.v)}{n.cut && "…"}</span>;
};

const ICONS = { out: "↑", in: "↓", sys: "•", bot: "🤖", log: " ", cmd: "›", res: "‹" };
const HINTS = { out: tr("приложение → Telegram"), in: tr("Telegram → приложение"), sys: tr("эмулятор"), bot: tr("бот"), log: tr("console приложения"), cmd: tr("ваша команда"), res: tr("результат") };

const Entry = memo(({ e }: { e: LogEntry }) => {
	const head = <>
		<time>{new Date(e.time).toLocaleTimeString(RU ? "ru" : "en", { hour12: false })}</time>
		<i title={HINTS[e.dir]}>{ICONS[e.dir]}</i>
	</>;
	const count = e.count > 1 && ` ×${e.count}`;
	if (e.args) return (
		<div className={clsx(styles.entry, styles.line)} data-dir={e.dir} data-level={e.level}>
			{head}<div>{e.args.map((n, i) => <Tree key={i} n={n} plain={e.dir !== "res"} />)}{count && <b>{count}</b>}</div>
		</div>
	);
	const text = e.data === undefined ? "" : typeof e.data === "string" ? e.data : JSON.stringify(e.data);
	return (
		<details className={clsx(styles.entry, e.warn && styles.warn)} data-type={e.type} data-dir={e.dir}>
			<summary>{head}<b>{e.type.replace(/^web_app_/, "")}{count}</b> <span>{text}</span></summary>
			<pre>{typeof e.data === "string" ? e.data : JSON.stringify(e.data, null, 2) ?? tr("без данных")}</pre>
		</details>
	);
});

const FILTERS: Record<string, (e: LogEntry) => boolean> = {
	[tr("Все")]: () => true,
	"Telegram": e => ["in", "out", "sys"].includes(e.dir),
	[tr("Логи")]: e => ["log", "cmd", "res"].includes(e.dir),
	[tr("Ошибки")]: e => !!e.warn || e.level === "error" || e.level === "warn",
	[tr("Бот")]: e => e.dir === "bot",
};
const matches = (e: LogEntry, text: string) => !text || `${e.type} ${e.args ? JSON.stringify(e.args) : ""}`.toLowerCase().includes(text);

// Одна на все приложения и переживает перезагрузку, как в Chrome
const HISTORY = "console:history";
let history: string[] = [];
chrome.storage.local.get(HISTORY).then(saved => { history = [...(saved[HISTORY] as string[] | undefined ?? []), ...history]; });
chrome.storage.onChanged.addListener(changes => { if (changes[HISTORY]) history = (changes[HISTORY].newValue as string[] | undefined) ?? []; });
const remember = (code: string) => {
	if (history[history.length - 1] === code) return;
	history = [...history, code].slice(-200);
	chrome.storage.local.set({ [HISTORY]: history });
};

const EXAMPLES = ['Telegram.WebApp.MainButton.setText("OK").show()', 'Telegram.WebApp.showAlert("Hello")', "Telegram.WebApp.initDataUnsafe"];

const Prompt = () => {
	const [code, setCode] = useState("");
	const [names, setNames] = useState<string[]>([]);
	/** Объект, чьи имена в списке: «Telegram.WebApp.» */
	const [owner, setOwner] = useState("");
	const [picked, setPicked] = useState(-1);
	/** На сколько команд назад отошли; 0 значит новая строка */
	const back = useRef(0);
	const latest = useRef(0);
	const input = useRef<HTMLTextAreaElement>(null);

	const close = () => { latest.current++; setNames([]); setPicked(-1); };
	const change = async (value: string, caret: number) => {
		setCode(value);
		close();
		const id = latest.current;
		const before = value.slice(0, caret);
		const [, path = "", prefix = ""] = /((?:[\w$]+\.)*)([\w$]*)$/.exec(before) ?? [];
		const inString = (before.match(/["'`]/g)?.length ?? 0) % 2 === 1;
		if (caret !== value.length || inString || !(path || prefix) || /^\d/.test(path || prefix) || /[)\]]\.$/.test(before.slice(0, before.length - prefix.length))) return;
		const list = await host.complete(path, prefix);
		if (id !== latest.current) return;
		setOwner(path);
		// Полностью набранное имя оставляем только ради справки
		setNames(list.filter(n => n !== prefix || docFor(path, n)));
	};
	const accept = (name: string) => {
		setCode(code.replace(/[\w$]*$/, "") + name);
		close();
		input.current?.focus();
	};
	const recall = (step: number) => {
		const next = back.current - step;
		if (next < 0 || next > history.length) return;
		back.current = next;
		setCode(next ? history[history.length - next] : "");
	};
	const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
		if (e.nativeEvent.isComposing) return;
		const arrow = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
		if (names.length && e.key === "Tab") { e.preventDefault(); accept(names[Math.max(0, picked)]); }
		else if (names.length && e.key === "Escape") close();
		else if (names.length && arrow) { e.preventDefault(); setPicked((picked + arrow + names.length) % names.length); }
		else if (arrow && !code.includes("\n")) { e.preventDefault(); recall(arrow); }
		else if (e.key === "Enter" && !e.shiftKey) {
			e.preventDefault();
			if (names.length && picked >= 0) return accept(names[picked]);
			if (!code.trim()) return;
			remember(code);
			back.current = 0;
			host.run(code);
			setCode("");
			close();
		}
	};
	// Внутри скобок напоминаем, что за метод и какие у него аргументы
	const [, callPath = "", callName = ""] = /((?:[\w$]+\.)+)([\w$]+)\([^()]*$/.exec(code) ?? [];
	const call = docFor(callPath, callName);
	const describe = (name: string, doc: ReturnType<typeof docFor>) => <><code>{name}{doc?.args != null && <i>({doc.args})</i>}</code>{doc && <span>{doc.text}</span>}</>;

	return <>
		<div className={styles.prompt}>
			{names.length > 0 && (
				<ul role="listbox" aria-label={tr("Подсказки")}>
					{names.map((n, i) => <li key={n} role="option" aria-selected={i === picked} ref={el => { if (i === picked) el?.scrollIntoView({ block: "nearest" }); }}
						aria-label={n} onMouseDown={e => { e.preventDefault(); accept(n); }}>{describe(n, docFor(owner, n))}</li>)}
				</ul>
			)}
			{!names.length && call && <div className={styles.callHint} role="note">{describe(callName, call)}</div>}
			<span>›</span>
			<textarea ref={input} aria-label={tr("Команда")} rows={Math.min(8, code.split("\n").length)} spellCheck={false} disabled={!host.rt.open}
				placeholder={host.rt.open ? "Telegram.WebApp…" : tr("Откройте приложение")} value={code}
				onChange={e => change(e.target.value, e.target.selectionStart)} onKeyDown={onKey} onBlur={close} />
		</div>
		<div className={styles.examples}>
			<p className={styles.hint}>{tr("Как консоль Chrome, но сразу внутри приложения: любой JavaScript и методы из документации Mini Apps. Например:")}</p>
			{EXAMPLES.map(e => <button key={e} disabled={!host.rt.open} title={tr("Вставить в строку")} onClick={() => { setCode(e); close(); input.current?.focus(); }}>{e}</button>)}
		</div>
	</>;
};

const ConsoleTab = () => {
	const [filter, setFilter] = useState("");
	const [kind, setKind] = useState(tr("Все"));
	const list = useRef<HTMLDivElement>(null);
	const stick = useRef(true);
	useEffect(() => { if (stick.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [host.log, kind, filter]);
	const text = filter.trim().toLowerCase();
	return <>
		<div className={styles.row}>
			<input aria-label={tr("Фильтр")} placeholder={tr("Фильтр")} value={filter} onChange={e => setFilter(e.target.value)} />
			<button onClick={() => host.clearLog()}>{tr("Очистить")}</button>
		</div>
		<div className={styles.kinds} role="group" aria-label={tr("Что показывать")}>
			{Object.keys(FILTERS).map(k => <button key={k} aria-pressed={k === kind} onClick={() => setKind(k)}>{k}</button>)}
		</div>
		<div className={styles.log} ref={list} onScroll={e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 30; }}>
			{host.log.filter(e => FILTERS[kind](e) && matches(e, text)).map(e => <Entry key={e.id} e={e} />)}
		</div>
		<Prompt />
	</>;
};

export default ConsoleTab;
