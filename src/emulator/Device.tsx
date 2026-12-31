import { PointerEvent, ReactNode, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { BottomButton, host, Sheet } from "./host";
import { Cutout } from "./Frame";
import Keyboard from "./Keyboard";
import { versionAtLeast } from "./presets";
import { FAMILY } from "./fonts";
import styles from "./device.module.scss";
import { tr } from "./i18n";

/** Заставка Telegram, если своей нет: четыре квадрата */
const SPLASH_ICON = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 78 78">'
	+ [[0, 0], [42, 0], [0, 42], [42, 42]].map(([x, y]) => `<rect x="${x}" y="${y}" width="36" height="36" rx="5"/>`).join("") + "</svg>");

const isDark = (hex: string) => {
	const n = parseInt(hex.slice(1), 16);
	return Math.sqrt(0.299 * (n >> 16) ** 2 + 0.587 * (n >> 8 & 255) ** 2 + 0.114 * (n & 255) ** 2) < 140;
};
const color = (value: string, fallback: string) => /^#[\da-f]{6}$/i.test(value) ? value : host.theme[value] ?? fallback;
/** Порог, по которому Telegram для Android выбирает тёмные кнопки навигации (ColorUtils.calculateLuminance) */
const isLightBar = (hex: string) => {
	const n = parseInt(hex.slice(1), 16);
	const [r, g, b] = [n >> 16, n >> 8 & 255, n & 255].map(v => v / 255).map(v => v < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b >= 0.721;
};
const onColor = (bg: string) => isDark(bg) ? "#ffffff" : "#000000";

/** Кнопки Android. «Главный экран» и «Недавние» для приложения одинаковы: оно сворачивается */
const NavButtons = ({ color, background, back }: { color: string; background?: string; back: () => void }) => {
	const { layout: l, rt } = host;
	const minimize = () => rt.open && host.setMinimized(true);
	const button = (label: string, icon: ReactNode, act: () => void) => (
		<button aria-label={label} title={label} onClick={act}>
			<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">{icon}</svg>
		</button>
	);
	return (
		<div className={clsx(styles.navButtons, l.land && styles.side)} style={{ color, background, [l.land ? "width" : "height"]: l.land ? l.system.right : l.system.bottom }}>
			{button(tr("Android: назад"), <path d="M14 2 3 9l11 7z" />, back)}
			{button(tr("Android: главный экран"), <circle cx="9" cy="9" r="7" />, minimize)}
			{button(tr("Android: недавние"), <rect x="2.5" y="2.5" width="13" height="13" rx="1" />, minimize)}
		</div>
	);
};

const SheetView = ({ sheet }: { sheet: Sheet }) => {
	const [input, setInput] = useState(sheet.input?.value ?? "");
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => box.current?.focus(), []);
	const t = host.theme;
	const { nav, system } = host.layout;
	const underButtons = nav === "buttons" && !sheet.popup && { paddingBottom: system.bottom + 20, paddingRight: system.right + 20 };
	return (
		<div className={clsx(styles.overlay, sheet.popup && styles.center)} onClick={e => e.target === e.currentTarget && host.answer(sheet, null)}>
			<div ref={box} tabIndex={-1} role="dialog" aria-label={sheet.title ?? tr("Окно Telegram")} className={styles.sheet}
				style={{ background: t.section_bg_color, color: t.text_color, ...underButtons }}
				onKeyDown={e => e.key === "Escape" && host.answer(sheet, null)}>
				{sheet.title && <b>{sheet.title}</b>}
				{sheet.image && <img src={sheet.image} alt={tr("Медиа истории")} />}
				{sheet.text && <p>{sheet.text}</p>}
				{sheet.input && <input aria-label={sheet.input.label} placeholder={sheet.input.label} value={input} onChange={e => setInput(e.target.value)} />}
				<div className={styles.actions}>
					{sheet.buttons.map((b, i) => (
						<button key={i} onClick={() => host.answer(sheet, b, input)} style={
							b.kind === "primary" ? { background: t.button_color, color: t.button_text_color }
								: { color: b.kind === "danger" ? t.destructive_text_color : t.accent_text_color }
						}>{b.text}</button>
					))}
					{sheet.errors && (
						<select aria-label={tr("Вернуть ошибку")} value="" onChange={e => host.answerError(sheet, e.target.value)}>
							<option value="" disabled>{tr("Вернуть ошибку…")}</option>
							{sheet.errors.codes.map(c => <option key={c}>{c}</option>)}
						</select>
					)}
				</div>
			</div>
		</div>
	);
};

const BarButton = ({ button, event }: { button: BottomButton; event: string }) => (
	<button className={clsx(styles.barButton, button.has_shine_effect && styles.shine)} data-event={event} aria-disabled={!button.is_active}
		style={{ background: button.color, color: button.text_color, opacity: button.is_active ? 1 : 0.6 }}
		onClick={() => button.is_active && !button.is_progress_visible && host.emit(event)}>
		{button.is_progress_visible ? <span className={styles.spinner} aria-label={tr("Загрузка")} /> : <>
			{button.icon_custom_emoji_id && <span title={tr("Эмодзи {0}", button.icon_custom_emoji_id)}>◆ </span>}{button.text}
		</>}
	</button>
);

const ICONS = {
	arrow: "M20 12H4.5M11.5 5l-7 7 7 7",
	chevron: "M15 4.5 7.5 12l7.5 7.5",
	close: "M6 6l12 12M18 6 6 18",
	shrink: "M20 4l-6 6M14 5v5h5M4 20l6-6M10 19v-5H5",
	// Точка: отрезок почти нулевой длины с круглыми концами
	dots: "M12 5v.01M12 12v.01M12 19v.01",
	dotsRow: "M5 12h.01M12 12h.01M19 12h.01",
};
/** Кнопки шапки рисуем сами: стрелки из шрифта на каждом компьютере свои и стоят криво */
const Icon = ({ name, size = 24 }: { name: keyof typeof ICONS; size?: number }) => (
	<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name.startsWith("dots") ? 3.6 : 2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
		<path d={ICONS[name]} />
	</svg>
);

/** Кнопки Telegram не отбирают фокус у поля в приложении: иначе клавиатура спрячется, и кнопка уедет из-под пальца до конца нажатия */
const keepFocus = (e: { preventDefault(): void }) => e.preventDefault();

const Menu = ({ close }: { close: () => void }) => {
	const { settings: s, rt, layout } = host;
	const item = (text: string, act: () => void, name?: string) => <button role="menuitem" data-telegram={name} onClick={() => { close(); act(); }}>{text}</button>;
	const t = host.theme;
	return (
		<>
			<div className={styles.menuBackdrop} onClick={close} />
			<div className={styles.menu} role="menu" style={{ background: t.section_bg_color, color: t.text_color, right: layout.system.right + 10, top: rt.fullscreen ? layout.system.top + 44 : 48 }}>
				{rt.settingsButton && item(tr("Настройки"), () => host.emit("settings_button_pressed"), "settings")}
				{item(tr("Открыть бота"), () => host.toast(tr("Telegram открыл бы @{0}", s.botUsername)))}
				{item(tr("Перезагрузить страницу"), () => host.start())}
				{layout.mobile && versionAtLeast(s.version, "8.0") && item(tr("Добавить на главный экран"), () => host.addToHomeScreen())}
				{item(tr("Свернуть"), () => host.setMinimized(true))}
			</div>
		</>
	);
};

const Device = ({ scale, radius }: { scale: number; radius: number | string }) => {
	const { settings: s, rt, layout: l, theme: t } = host;
	const [menu, setMenu] = useState(false);
	const drag = useRef<{ y: number; h: number } | null>(null);
	/** Координата вдоль телефона: он может лежать боком */
	const along = (e: PointerEvent) => !l.tilted ? e.clientY : l.land ? -e.clientX : e.clientX;

	const onDown = (e: PointerEvent) => {
		if (!l.mobile || rt.fullscreen || (e.target as Element).closest("button")) return;
		drag.current = { y: along(e), h: l.sheet };
		e.currentTarget.setPointerCapture(e.pointerId);
		// Сразу включает класс dragging: он отключает iframe, который живёт в другом процессе и забирает события мыши
		host.set({ dragHeight: l.sheet });
	};
	const onMove = (e: PointerEvent) => {
		if (!drag.current) return;
		const h = drag.current.h - (along(e) - drag.current.y) / scale;
		host.set({ dragHeight: Math.round(Math.min(l.maxSheet, Math.max(120, h))) });
	};
	const onUp = () => {
		if (!drag.current) return;
		drag.current = null;
		const h = rt.dragHeight;
		if (h === null) return;
		if (h < l.minSheet * 0.7) {
			host.set({ dragHeight: null });
			host.requestClose();
		} else {
			host.set({ dragHeight: null, expanded: !host.canCollapse || h > (l.minSheet + l.maxSheet) / 2 });
		}
	};

	const header = color(rt.header, t.bg_color);
	// Подпись под именем пишет сам Telegram для iOS (WebAppTitleView). На своём цвете шапки это цвет имени, но прозрачнее
	const subtitle = rt.header.startsWith("#") ? onColor(header) + (isDark(header) ? "99" : "a3") : t.subtitle_text_color;
	const background = color(rt.background, t.bg_color);
	// Телефон уменьшен под окно, и край листа попадает на дробный пиксель: фон приложения просвечивал бы линией над шапкой
	const sheetBackground = rt.fullscreen ? background : `linear-gradient(${header} 28px, ${background} 28px)`;
	const splashColor = rt.splashBackground || t.bg_color;
	const bar = color(rt.bottomBar, t.bottom_bar_bg_color);
	// Полосу под кнопками Android приложение красит через setBottomBarColor
	const shown = rt.open && !rt.minimized;
	const overKeyboard = l.keyboard > 0 && !l.land;
	const strip = !shown || rt.fullscreen ? undefined : overKeyboard ? "transparent" : bar;
	const navColor = (overKeyboard ? s.scheme === "light" : shown ? isLightBar(bar) : s.scheme === "light") ? "#000000" : "#ffffff";
	// Развёрнутое приложение: Android (BotWebViewSheet) красит полосу с часами в цвет шапки, iOS оставляет её чёрной.
	// В половину экрана за приложением виден затемнённый чат
	const android = s.platform === "android";
	const covered = shown && l.mobile && !rt.fullscreen && l.sheet >= l.maxSheet;
	const topColor = android ? header : "#000000";
	const statusColor = rt.fullscreen && rt.open ? onColor(background) : covered ? onColor(topColor) : "#ffffff";
	const { main, secondary } = rt;
	const secondaryFirst = secondary.position === "left" || secondary.position === "top";
	const back = () => rt.backButton ? host.emit("back_button_pressed") : host.requestClose();
	const backLabel = rt.backButton ? tr("Назад") : tr("Закрыть");
	const apple = s.platform === "ios" || s.platform === "macos";
	const backIcon = !rt.backButton ? "close" : apple ? "chevron" : "arrow", dots = apple ? "dotsRow" : "dots";

	return (
		<div className={styles.device} style={{ width: l.w, height: l.h, borderRadius: radius, colorScheme: s.scheme, fontFamily: FAMILY[s.platform] }} data-testid="device">
			<div className={styles.chat} data-dark={s.scheme === "dark" || undefined} data-dimmed={shown && l.mobile || undefined}>
				{(!rt.open || rt.minimized) && (
					<button className={styles.launch} disabled={!host.url} onClick={() => rt.open ? host.setMinimized(false) : host.start()}>
						{!host.url ? tr("Введите адрес приложения сверху") : rt.minimized ? tr("Развернуть приложение") : tr("Открыть {0}", s.botName)}
					</button>
				)}
			</div>

			{l.system.top > 0 && <div className={styles.top} data-testid="top" style={{ height: l.system.top + 12, left: l.pad.left, right: l.pad.right, background: topColor, opacity: covered ? 1 : 0 }} />}

			{rt.open && (
				<div className={clsx(styles.appSheet, rt.dragHeight !== null && styles.dragging)}
					style={{ left: l.pad.left, right: l.pad.right, height: l.maxSheet, transform: `translateY(${rt.minimized ? l.h : l.maxSheet - l.sheet}px)`, borderRadius: l.mobile && !rt.fullscreen && !(android && covered) ? "12px 12px 0 0" : 0, background: sheetBackground }}>
					{!rt.fullscreen && (
						<div className={styles.header} onMouseDown={keepFocus} style={{ background: header, color: onColor(header), paddingLeft: l.safe.left + 8, paddingRight: l.safe.right + 8 }}
							onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
							<button aria-label={backLabel} data-telegram={rt.backButton ? "back" : "close"} onClick={back}><Icon name={backIcon} /></button>
							<div className={clsx(styles.title, s.platform === "ios" && styles.centered)}>
								<b>{s.botName}</b>
								{s.platform === "ios" && <small style={{ color: subtitle }}>{tr("мини-приложение")}</small>}
							</div>
							<button aria-label={tr("Меню")} aria-haspopup="menu" data-telegram="menu" onClick={() => setMenu(true)}><Icon name={dots} size={22} /></button>
						</div>
					)}
					<div style={{ position: "relative", height: l.webview, background }}>
						<iframe key={rt.launch} ref={el => { host.frame = el; }} name={rt.frameName} src={rt.src} title="Mini App"
							allow="camera *; microphone *; geolocation *; clipboard-read *; clipboard-write *; fullscreen *; autoplay *; encrypted-media *; payment *; web-share *"
							style={{ background, colorScheme: s.scheme }}
							onLoad={() => { if (!host.rt.ready) host.set({ ready: true }); }} />
						{(!rt.ready || rt.splash) && (
							<div className={styles.placeholder} data-testid="splash" style={{ background: splashColor, height: l.visible, color: t.hint_color }}>
								{l.mobile || s.splash.icon
									? <span className={styles.splashIcon} style={{
										maskImage: `url("${s.splash.icon || SPLASH_ICON}")`,
										backgroundColor: `color-mix(in srgb, ${splashColor}, ${isLightBar(splashColor) ? "#000" : "#fff"} 12%)`,
									}} />
									: <span className={styles.spinner} />}
							</div>
						)}
					</div>
				</div>
			)}

			{rt.open && !rt.minimized && l.bar > 0 && (
				<div className={clsx(styles.bar, l.stacked && styles.stacked)} onMouseDown={keepFocus} style={{ background: bar, bottom: l.keyboard, height: l.bar, left: l.pad.left, right: l.pad.right, paddingLeft: l.safe.left + 8, paddingRight: l.safe.right + 8 }}>
					{secondaryFirst && secondary.is_visible && <BarButton button={secondary} event="secondary_button_pressed" />}
					{main.is_visible && <BarButton button={main} event="main_button_pressed" />}
					{!secondaryFirst && secondary.is_visible && <BarButton button={secondary} event="secondary_button_pressed" />}
				</div>
			)}
			{l.keyboard > 0 && <Keyboard />}

			{rt.open && rt.fullscreen && (
				<div className={styles.floating} onMouseDown={keepFocus} style={{ top: l.system.top, left: l.system.left + 12, right: l.system.right + 12 }}>
					<button data-telegram={rt.backButton ? "back" : "close"} onClick={back}><Icon name={backIcon} size={18} />{backLabel}</button>
					<span>
						<button aria-label={tr("Выйти из полного экрана")} onClick={() => host.exitFullscreen()}><Icon name="shrink" size={18} /></button>
						<button aria-label={tr("Меню")} aria-haspopup="menu" data-telegram="menu" onClick={() => setMenu(true)}><Icon name={dots} size={18} /></button>
					</span>
				</div>
			)}
			{menu && rt.open && <Menu close={() => setMenu(false)} />}
			{rt.sheets.length > 0 && <SheetView key={rt.sheets[0].id} sheet={rt.sheets[0]} />}

			<Cutout />
			{l.system.top > 0 && <div className={styles.status} style={{ height: l.system.top, color: statusColor, paddingLeft: l.system.left + 28, paddingRight: l.system.right + 28 }}><span>9:41</span><span>{{ online: "5G ", slow: "E ", offline: "" }[host.network]}100%</span></div>}
			{l.nav === "gestures" && shown && !l.keyboard && l.pad.bottom > 0 && <div className={styles.strip} style={{ height: l.pad.bottom, background: bar }} />}
			{l.nav === "gestures" && <div className={clsx(styles.homeIndicator, s.platform === "android" && styles.androidIndicator)}
				// Chrome неверно рисует backdrop-filter в повёрнутом блоке
				style={l.tilted ? { backdropFilter: "none", background: l.pad.bottom ? navColor : onColor(l.bar ? bar : background) } : undefined} />}
			{l.nav === "buttons" && <NavButtons color={navColor} background={strip} back={() => menu ? setMenu(false) : host.systemBack()} />}
			{host.haptics && rt.haptic.n > 0 && <div key={`h${rt.haptic.n}`} className={styles.haptic}>{rt.haptic.kind}</div>}
		</div>
	);
};

export default Device;
