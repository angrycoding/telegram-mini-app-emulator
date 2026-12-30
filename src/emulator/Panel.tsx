import { useState } from "react";
import clsx from "clsx";
import { Data, host, Settings } from "./host";
import type { Network, Sleep } from "../conditions";
import { DEVICES, VERSIONS } from "./presets";
import { CheckBox, Field, Num, Select, set, Text } from "./controls";
import BotTab from "./BotTab";
import ConsoleTab from "./ConsoleTab";
import InitDataTab from "./InitDataTab";
import { COMMON_OPTIONS, formats, localeOf, OTHER_OPTIONS, regionOptions, telegramLang } from "./languages";
import { hasStartParam, LAUNCH_MODES, LaunchMode } from "./launch";
import styles from "./index.module.scss";
import { tr } from "./i18n";

const LaunchTab = () => {
	const s = host.settings, u = s.user;
	const r = s.receiver;
	const chat = (patch: Partial<Settings["chat"]>) => set({ chat: { ...s.chat, ...patch } });
	const receiver = (patch: Partial<Settings["receiver"]>) => set({ receiver: { ...r, ...patch } });
	const user = (patch: Partial<Settings["user"]>) => set({ user: { ...u, ...patch } });
	return <>
		<Select label={tr("Откуда открыто")} value={s.launchMode} options={Object.entries(LAUNCH_MODES)} onChange={v => set({ launchMode: v as LaunchMode })} />
		{s.manualInitData && <p className={styles.hint}>{tr("initData введён вручную, поэтому поля пользователя, чата и start_param ниже на него не влияют.")}</p>}
		{hasStartParam(s.launchMode) && <Text label="start_param" value={s.startParam} onChange={startParam => set({ startParam })} />}
		{s.launchMode === "direct" && <Select label={tr("Тип чата")} value={s.chatType} onChange={chatType => set({ chatType })}
			options={["sender", "private", "group", "supergroup", "channel"].map(t => [t, t])} />}
		{(s.launchMode === "attachment" || s.launchMode === "joinRequest") && <>
			<Select label={tr("Чат")} value={s.chat.type} onChange={type => chat({ type })}
				options={[...(s.launchMode === "attachment" ? [["private", tr("личный (receiver)")]] : []), ["group", "group"], ["supergroup", "supergroup"], ["channel", "channel"]] as [string, string][]} />
			{s.launchMode === "attachment" && s.chat.type === "private" ? <>
				<Num label={tr("ID собеседника")} value={r.id} onChange={id => receiver({ id })} />
				<Text label={tr("Имя собеседника")} value={r.first_name} onChange={first_name => receiver({ first_name })} />
				<Text label={tr("Username собеседника")} value={r.username} onChange={username => receiver({ username })} />
				<CheckBox label={tr("Собеседник — бот")} value={r.is_bot} onChange={is_bot => receiver({ is_bot })} />
			</> : <>
				<Num label={tr("ID чата")} value={s.chat.id} onChange={id => chat({ id })} />
				<Text label={tr("Название чата")} value={s.chat.title} onChange={title => chat({ title })} />
				<Text label={tr("Username чата")} value={s.chat.username} onChange={username => chat({ username })} />
			</>}
			{s.launchMode === "attachment" && <Num label={tr("can_send_after, с")} value={s.canSendAfter} onChange={canSendAfter => set({ canSendAfter })} />}
		</>}
		<h3>{tr("Пользователь")}</h3>
		<Num label="ID" value={u.id} onChange={id => user({ id })} />
		<Text label={tr("Имя")} value={u.first_name} onChange={first_name => user({ first_name })} />
		<Text label={tr("Фамилия")} value={u.last_name} onChange={last_name => user({ last_name })} />
		<Text label="Username" value={u.username} onChange={username => user({ username })} />
		<Text label={tr("Язык")} value={u.language_code} onChange={language_code => user({ language_code })} />
		<Text label={tr("Фото (URL)")} value={u.photo_url} onChange={photo_url => user({ photo_url })} />
		<Text label={tr("Телефон")} value={s.phone} onChange={v => set({ phone: v.replace(/\D/g, "") })} />
		<CheckBox label="Telegram Premium" value={u.is_premium} onChange={is_premium => user({ is_premium })} />
	</>;
};

const Language = () => {
	const { lang, user } = host.settings;
	const choose = (lang: string) => set({ lang, user: { ...user, language_code: telegramLang(lang) } });
	const current = lang && localeOf(telegramLang(lang)), regions = lang ? regionOptions(lang) : [];
	const listed = [...COMMON_OPTIONS, ...OTHER_OPTIONS].some(([l]) => l === current);
	const options = (list: [string, string][]) => list.map(([value, name]) => <option key={value} value={value}>{name}</option>);
	return <>
		<Field label={tr("Язык системы")}>
			<select value={current} onChange={e => choose(e.target.value)}>
				<option value="">{tr("как в Chrome")}</option>
				{!listed && current && <option value={current}>{current}</option>}
				<optgroup label={tr("Частые")}>{options(COMMON_OPTIONS)}</optgroup>
				<optgroup label={tr("Остальные языки Telegram")}>{options(OTHER_OPTIONS)}</optgroup>
			</select>
		</Field>
		{regions.length > 1 && <Select label={tr("Регион")} value={lang} options={regions} onChange={choose} />}
		{!formats(lang) && <p className={styles.hint}>{tr("Chrome не умеет писать даты и числа на этом языке. Код языка приложение получит правильный.")}</p>}
	</>;
};

const DeviceTab = () => {
	const { settings: s, rt, layout: l } = host;
	const yes = (v: boolean) => v ? tr("да") : tr("нет");
	return <>
		<Select label={tr("Устройство")} value={s.device} options={Object.entries(DEVICES).map(([k, d]) => [k, d.name])} onChange={device => set({ device })} />
		<Language />
		{l.mobile && <CheckBox label={tr("Блокировка поворота, как в шторке телефона")} value={s.rotationLock} onChange={rotationLock => set({ rotationLock })} />}
		{l.mobile && <CheckBox label={tr("Показывать клавиатуру при касании поля")} value={s.autoKeyboard} onChange={autoKeyboard => set({ autoKeyboard })} />}
		<CheckBox label={tr("Рисовать корпус устройства")} value={s.frame} onChange={frame => set({ frame })} />
		{s.platform === "android" && <Select label={tr("Навигация Android")} value={s.navigation} options={[["gestures", tr("полоска (жесты)")], ["buttons", tr("три кнопки")]]}
			onChange={v => set({ navigation: v as Settings["navigation"] })} />}
		<Select label={tr("Версия Mini Apps")} value={s.version} options={VERSIONS.map(v => [v, v])} onChange={version => set({ version })} />
		<Select label={tr("Открывать")} value={s.startMode} options={[["auto", tr("как в Telegram")], ["compact", tr("в половину экрана")], ["expanded", tr("развёрнутым")], ["fullscreen", tr("на весь экран")]]}
			onChange={v => set({ startMode: v as Settings["startMode"] })} />
		<CheckBox label={tr("Подменять User-Agent на мобильный")} value={s.emulateUA} onChange={emulateUA => set({ emulateUA })} />
		<CheckBox label={tr("Блокировать методы с чужого домена")} value={s.originGuard} onChange={originGuard => set({ originGuard })} />
		{s.platform === "android" && <Select label={tr("Класс производительности")} value={s.performance} options={["LOW", "AVERAGE", "HIGH"].map(v => [v, v])}
			onChange={v => set({ performance: v as Settings["performance"] })} />}
		<CheckBox label={tr("Статус ярлыка на главном экране неизвестен")} value={s.homeScreenUnknown} onChange={homeScreenUnknown => set({ homeScreenUnknown })} />
		<Select label={tr("Интернет")} value={host.network} options={[["online", tr("включён")], ["slow", tr("медленный")], ["offline", tr("выключен")]]} onChange={v => host.setNetwork(v as Network)} />
		{host.network === "slow" && <p className={styles.hint}>{tr("Запросы приложения ждут 2 секунды. Картинки и скрипты грузятся как обычно.")}</p>}
		<Select label={tr("Свёрнутое приложение")} value={s.sleepMinimized} options={[["", tr("работает дальше")], ["cut", tr("засыпает, соединение рвётся")], ["silent", tr("засыпает, соединение молчит")]]}
			onChange={v => set({ sleepMinimized: v as Sleep })} />
		{s.sleepMinimized === "silent" && <p className={styles.hint}>{tr("Сервер считает приложение живым, хотя оно не отвечает. Об обрыве он узнает, когда что-нибудь пришлёт после пробуждения.")}</p>}
		<h3>{tr("Действия")}</h3>
		<div className={styles.row}>
			<button disabled={!rt.open} onClick={() => host.setMinimized(!rt.minimized)}>{rt.minimized ? tr("Развернуть") : tr("Свернуть")}</button>
			<button disabled={!rt.open} onClick={() => host.requestClose()}>{tr("Закрыть")}</button>
		</div>
		<h3>{tr("Состояние")}</h3>
		<dl className={styles.state}>
			<dt>{tr("SDK на связи")}</dt><dd>{yes(rt.connected)}</dd>
			<dt>Viewport</dt><dd>{l.webWidth} × {l.visible}</dd>
			<dt>Safe area</dt><dd>{l.safe.top} / {l.safe.right} / {l.safe.bottom} / {l.safe.left}</dd>
			<dt>Content safe area</dt><dd>{l.content.top} / 0 / 0 / 0</dd>
			<dt>{tr("Полный экран")}</dt><dd>{yes(rt.fullscreen)}</dd>
			<dt>{tr("Подтверждать закрытие")}</dt><dd>{yes(rt.closingConfirmation)}</dd>
			<dt>{tr("Вертикальные свайпы")}</dt><dd>{yes(rt.verticalSwipes)}</dd>
			<dt>{tr("Ориентация заблокирована")}</dt><dd>{yes(rt.orientationLocked)}</dd>
		</dl>
	</>;
};

const ThemeTab = () => {
	const { settings: s, theme } = host;
	const colors = (next: Record<string, string>) => set({ colors: { ...s.colors, [s.scheme]: next } });
	return <>
		<Select label={tr("Схема")} value={s.autoScheme ? "system" : s.scheme} options={[["system", tr("системная")], ["light", tr("светлая")], ["dark", tr("тёмная")]]} onChange={v => host.setTheme(v as "system" | Settings["scheme"])} />
		<p className={styles.hint}>{tr("Изменения сразу уходят в приложение событием theme_changed.")}</p>
		{Object.entries(theme).map(([k, v]) => (
			<Field key={k} label={k}><input type="color" value={v} onChange={e => colors({ ...s.colors[s.scheme], [k]: e.target.value })} /></Field>
		))}
		<button onClick={() => colors({})}>{tr("Вернуть стандартные цвета")}</button>
		<Splash />
	</>;
};

const Store = ({ title, name }: { title: string; name: "cloud" | "device" | "secure" | "secureBackup" }) => {
	const items = host.data[name];
	const [key, setKey] = useState("");
	const save = (next: Record<string, string>) => host.setData({ [name]: next } as Partial<Data>);
	return <>
		<h3>{title} <small>{Object.keys(items).length}</small></h3>
		{Object.entries(items).map(([k, v]) => (
			<div key={k} className={styles.item}>
				<code title={k}>{k}</code>
				<input aria-label={tr("Значение {0}", k)} value={v} onChange={e => save({ ...items, [k]: e.target.value })} />
				<button aria-label={tr("Удалить {0}", k)} onClick={() => { const { [k]: _, ...rest } = items; save(rest); }}>✕</button>
			</div>
		))}
		<form className={styles.item} onSubmit={e => { e.preventDefault(); if (key) { save({ ...items, [key]: "" }); setKey(""); } }}>
			<input aria-label={tr("Новый ключ {0}", title)} placeholder={tr("новый ключ")} value={key} onChange={e => setKey(e.target.value)} /><button>{tr("Добавить")}</button>
		</form>
	</>;
};

const Serverless = () => {
	const list = host.settings.serverless;
	const [name, setName] = useState("");
	const save = (serverless: Settings["serverless"]) => set({ serverless });
	const patch = (i: number, p: Partial<Settings["serverless"][number]>) => save(list.map((e, n) => n === i ? { ...e, ...p } : e));
	const valid = (text: string) => { try { return !text.trim() || JSON.parse(text) !== undefined; } catch { return false; } };
	return <>
		<h3>Serverless <small>{list.length}</small></h3>
		<p className={styles.hint}>{tr("Ответы для Telegram.WebApp.Serverless.call. Функции, которых здесь нет, вызываются на вашем сайте по адресу /api/имя.")}</p>
		{list.map((e, i) => (
			<div key={e.name} className={styles.endpoint}>
				<div className={styles.item}>
					<code title={e.name}>{e.name}</code>
					<select aria-label={tr("Исход {0}", e.name)} value={e.ok ? "ok" : "error"} onChange={v => patch(i, v.target.value === "ok" ? { ok: true, text: "{}" } : { ok: false, text: '{ "error_code": 400, "description": "Bad Request" }' })}>
						<option value="ok">{tr("успех")}</option><option value="error">{tr("ошибка")}</option>
					</select>
					<button aria-label={tr("Удалить {0}", e.name)} onClick={() => save(list.filter((_, n) => n !== i))}>✕</button>
				</div>
				<textarea aria-label={tr("Ответ {0}", e.name)} rows={Math.min(8, Math.max(2, e.text.split("\n").length))} spellCheck={false} value={e.text}
					aria-invalid={!valid(e.text)} onChange={v => patch(i, { text: v.target.value })} />
				{!valid(e.text) && <p className={styles.hint}>{tr("Это не JSON: приложение получит ошибку 500.")}</p>}
			</div>
		))}
		<form className={styles.item} onSubmit={e => {
			e.preventDefault();
			const key = name.trim();
			if (key && !list.some(x => x.name === key)) { save([...list, { name: key, ok: true, text: "{}" }]); setName(""); }
		}}>
			<input aria-label={tr("Новая функция")} placeholder={tr("имя функции")} value={name} onChange={e => setName(e.target.value)} /><button>{tr("Добавить")}</button>
		</form>
	</>;
};

const Splash = () => {
	const { splash } = host.settings, { theme } = host;
	const patch = (p: Partial<Settings["splash"]>) => set({ splash: { ...splash, ...p } });
	const color = (label: string, key: Exclude<keyof Settings["splash"], "icon">) => (
		<Field label={splash[key] ? label : tr("{0} (не задан)", label)}><input type="color" value={splash[key] || theme.bg_color} onChange={e => patch({ [key]: e.target.value })} /></Field>
	);
	const load = async (file?: File) => {
		if (!file) return;
		if (file.size > 200_000) return host.toast(tr("Иконка больше 200 КБ"));
		const reader = new FileReader();
		reader.onload = () => patch({ icon: String(reader.result) });
		reader.readAsDataURL(file);
	};
	return <>
		<h3>{tr("Заставка загрузки")}</h3>
		<p className={styles.hint}>{tr("То, что задаётся в BotFather: Bot Settings → Configure Mini App. Иконка рисуется одним цветом.")}</p>
		<Field label={tr("Иконка (SVG или PNG)")}><input type="file" accept=".svg,.png" onChange={e => { load(e.target.files?.[0]); e.target.value = ""; }} /></Field>
		{color(tr("Фон, светлая тема"), "background")}{color(tr("Фон, тёмная тема"), "backgroundDark")}
		{color(tr("Шапка, светлая тема"), "header")}{color(tr("Шапка, тёмная тема"), "headerDark")}
		<div className={styles.row}>
			<button disabled={!host.url} onClick={() => host.start(true)}>{tr("Показать заставку")}</button>
			<button onClick={() => set({ splash: { icon: "", background: "", backgroundDark: "", header: "", headerDark: "" } })}>{tr("Сбросить заставку")}</button>
		</div>
	</>;
};

const DataTab = () => {
	const d = host.data;
	const access = (label: string, key: "locationAccess" | "biometryAccess") => (
		<Select label={label} value={String(d[key])} options={[["null", tr("ещё не спрашивали")], ["true", tr("разрешено")], ["false", tr("запрещено")]]}
			onChange={v => host.setData({ [key]: JSON.parse(v) })} />
	);
	if (!host.url) return <p className={styles.hint}>{tr("Откройте приложение: данные хранятся отдельно для каждого адреса и пользователя.")}</p>;
	return <>
		<Store title="CloudStorage" name="cloud" />
		<Store title="DeviceStorage" name="device" />
		<Store title="SecureStorage" name="secure" />
		<Store title={tr("SecureStorage с прошлого телефона")} name="secureBackup" />
		<button onClick={() => host.changePhone()}>{tr("Сменить телефон (проверка restoreItem)")}</button>
		<Serverless />
		<h3>{tr("Разрешения")}</h3>
		<CheckBox label={tr("Бот может писать пользователю")} value={d.writeAccess} onChange={writeAccess => host.setData({ writeAccess })} />
		<CheckBox label={tr("Управление эмодзи-статусом")} value={d.emojiAccess} onChange={emojiAccess => host.setData({ emojiAccess })} />
		<CheckBox label={tr("Контакт передан")} value={d.contactShared} onChange={contactShared => host.setData({ contactShared })} />
		<CheckBox label={tr("Есть на главном экране")} value={d.onHomeScreen} onChange={onHomeScreen => host.setData({ onHomeScreen })} />
		{access(tr("Геопозиция"), "locationAccess")}
		{access(tr("Биометрия"), "biometryAccess")}
		{(["camera", "microphone"] as const).map(k => (
			<Select key={k} label={k === "camera" ? tr("Камера (Telegram Web)") : tr("Микрофон (Telegram Web)")} value={d[k]}
				options={[["not_requested", tr("ещё не спрашивали")], ["granted", tr("разрешено")], ["denied", tr("запрещено")], ["unavailable", tr("нет устройства")]]}
				onChange={v => host.setData({ [k]: v })} />
		))}
		<Text label={tr("Биометрический токен")} value={d.biometryToken} onChange={biometryToken => host.setData({ biometryToken })} />
		<button className={styles.danger} onClick={() => host.resetData()}>{tr("Сбросить все данные и разрешения")}</button>
	</>;
};

const SensorsTab = () => {
	const s = host.settings, loc = s.location;
	const place = (patch: Partial<Settings["location"]>) => set({ location: { ...loc, ...patch } });
	const angle = (key: "alpha" | "beta" | "gamma", label: string, min: number, max: number) => (
		<Field label={`${label}: ${host.orientation[key]}°`}>
			<input type="range" min={min} max={max} value={host.orientation[key]} onChange={e => host.setOrientation({ [key]: Number(e.target.value) })} />
		</Field>
	);
	return <>
		<h3>{tr("Движение")}</h3>
		<CheckBox label={tr("Датчики есть на устройстве")} value={s.sensors} onChange={sensors => set({ sensors })} />
		{angle("alpha", "alpha", 0, 360)}{angle("beta", "beta", -180, 180)}{angle("gamma", "gamma", -90, 90)}
		<p className={styles.hint}>{tr("Акселерометр и гироскоп вычисляются из этих углов.")}</p>
		<button onClick={() => host.shake()}>{tr("Встряхнуть")}</button>
		<h3>{tr("Геопозиция")}</h3>
		<CheckBox label={tr("Доступна на устройстве")} value={loc.available} onChange={available => place({ available })} />
		<Num label={tr("Широта")} value={loc.latitude} onChange={latitude => place({ latitude })} />
		<Num label={tr("Долгота")} value={loc.longitude} onChange={longitude => place({ longitude })} />
		<Num label={tr("Высота, м")} value={loc.altitude} onChange={altitude => place({ altitude })} />
		<Num label={tr("Скорость, м/с")} value={loc.speed} onChange={speed => place({ speed })} />
		<Num label={tr("Курс, °")} value={loc.course} onChange={course => place({ course })} />
		<Num label={tr("Точность, м")} value={loc.accuracy} onChange={accuracy => place({ accuracy })} />
		<h3>{tr("Биометрия")}</h3>
		<Select label={tr("Тип")} value={s.biometry} options={[["face", tr("лицо")], ["finger", tr("отпечаток")], ["", tr("нет на устройстве")]]} onChange={v => set({ biometry: v as Settings["biometry"] })} />
	</>;
};

const TABS = { [tr("Консоль")]: ConsoleTab, [tr("Запуск")]: LaunchTab, "initData": InitDataTab, [tr("Бот")]: BotTab, [tr("Устройство")]: DeviceTab, [tr("Тема")]: ThemeTab, [tr("Данные")]: DataTab, [tr("Датчики")]: SensorsTab };

const Panel = () => {
	const [tab, setTab] = useState<keyof typeof TABS>(tr("Консоль"));
	const Tab = TABS[tab];
	return (
		<aside className={styles.panel}>
			<nav role="tablist">
				{(Object.keys(TABS) as (keyof typeof TABS)[]).map(name =>
					<button key={name} role="tab" aria-selected={name === tab} onClick={() => setTab(name)}>{name}</button>)}
			</nav>
			{host.stale && (
				<div className={styles.banner}>
					<p className={styles.staleText}>{tr("Расширение обновилось, но Chrome ещё не перезагрузил его: консоль и клавиатура не работают.")}</p>
					<button onClick={() => host.reloadExtension()}>{tr("Перезагрузить расширение")}</button>
				</div>
			)}
			{host.rt.open && host.rt.ready && !host.rt.connected && (
				<p className={styles.banner}>{tr("Приложение загрузилось, но SDK молчит. Проверьте, что на странице подключён telegram-web-app.js или другой SDK.")}</p>
			)}
			<div className={clsx(styles.tab, tab === tr("Консоль") && styles.events)}><Tab /></div>
		</aside>
	);
};

export default Panel;
