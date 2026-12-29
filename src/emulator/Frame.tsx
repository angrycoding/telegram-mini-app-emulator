import { ReactNode } from "react";
import { host, Insets } from "./host";
import { DEVICES } from "./presets";
import styles from "./device.module.scss";

/** Корпус телефона в портретной ориентации. Размеры в px экрана, нарисовано по пропорциям настоящих устройств */
interface Phone {
	/** Скругление экрана */
	radius: number;
	/** Чёрная рамка вокруг экрана */
	bezel: Insets;
	/** Скругление корпуса, если оно не повторяет экран */
	outer?: number;
	/** Металлический ободок: тёмный и светлый оттенки */
	metal: [string, string];
	/** Кнопки сбоку: отступ от верха корпуса и длина */
	left: [number, number][];
	right: [number, number][];
	/** Вырез: рисуется поверх экрана шириной w */
	cutout?: (w: number) => ReactNode;
	/** Детали на рамке; координаты от угла корпуса */
	extra?: (w: number, h: number) => ReactNode;
}

const EDGE = 4, BUTTON = 3;
const even = (n: number): Insets => ({ top: n, right: n, bottom: n, left: n });

const PHONES: Record<string, Phone> = {
	iphone16pro: {
		radius: 55, bezel: even(8), metal: ["#77736d", "#c9c4bb"],
		left: [[168, 34], [232, 62], [310, 62]], right: [[262, 102], [560, 66]],
		cutout: w => <><rect x={w / 2 - 62.5} y={14} width={125} height={37} rx={18.5} /><circle cx={w / 2 + 44} cy={32.5} r={6} fill="#14182b" /></>,
	},
	iphone14: {
		radius: 47, bezel: even(11), metal: ["#31383f", "#6d7780"],
		left: [[118, 32], [178, 60], [254, 60]], right: [[204, 96]],
		cutout: w => {
			const l = w / 2 - 81, r = w / 2 + 81;
			return <>
				<path d={`M${l - 6} 0 Q${l} 0 ${l} 6 V13 Q${l} 33 ${l + 20} 33 H${r - 20} Q${r} 33 ${r} 13 V6 Q${r} 0 ${r + 6} 0 Z`} />
				<rect x={w / 2 - 24} y={2} width={48} height={4} rx={2} fill="#23262b" /><circle cx={w / 2 - 52} cy={18} r={5.5} fill="#14182b" />
			</>;
		},
	},
	iphonese: {
		radius: 2, bezel: { top: 100, bottom: 100, left: 16, right: 16 }, outer: 58, metal: ["#3a3d42", "#83878d"],
		left: [[96, 30], [160, 56], [230, 56]], right: [[160, 56]],
		extra: (w, h) => <>
			<rect x={w / 2 - 30} y={50} width={60} height={6} rx={3} fill="#2c2f34" /><circle cx={w / 2 - 54} cy={53} r={5} fill="#1b2136" />
			<circle cx={w / 2} cy={h - 54} r={31} fill="#0b0b0d" stroke="#4a4d53" strokeWidth={2.5} />
		</>,
	},
	pixel8: {
		radius: 38, bezel: { top: 11, bottom: 13, left: 10, right: 10 }, metal: ["#4d5155", "#a4a9ad"],
		left: [], right: [[236, 60], [326, 118]],
		cutout: w => <><circle cx={w / 2} cy={19} r={11} /><circle cx={w / 2} cy={19} r={4} fill="#14182b" /></>,
	},
	galaxya34: {
		radius: 28, bezel: { top: 9, bottom: 17, left: 8, right: 8 }, metal: ["#53565b", "#b9bdc3"],
		left: [], right: [[158, 92], [276, 52]],
		// Каплевидный вырез
		cutout: w => <><path d={`M${w / 2 - 22} 0 Q${w / 2 - 13} 0 ${w / 2 - 12} 9 A12 12 0 0 0 ${w / 2 + 12} 9 Q${w / 2 + 13} 0 ${w / 2 + 22} 0 Z`} /><circle cx={w / 2} cy={10} r={4} fill="#14182b" /></>,
	},
	pocox3pro: {
		radius: 32, bezel: { top: 9, bottom: 16, left: 8, right: 8 }, metal: ["#2f3a4a", "#8593a6"],
		left: [], right: [[206, 98], [326, 58]],
		cutout: w => <><circle cx={w / 2} cy={17} r={10} /><circle cx={w / 2} cy={17} r={4} fill="#14182b" /></>,
	},
	galaxys8: {
		radius: 24, bezel: { top: 42, bottom: 36, left: 5, right: 5 }, outer: 40, metal: ["#23262c", "#6b7280"],
		left: [[150, 104], [284, 42]], right: [[236, 50]],
		extra: w => <>
			<rect x={w / 2 - 26} y={22} width={52} height={5} rx={2.5} fill="#2c2f34" /><circle cx={w / 2 + 84} cy={24} r={6} fill="#1b2136" />
			<circle cx={w / 2 - 60} cy={24} r={3.5} fill="#1d1f24" /><circle cx={w / 2 - 78} cy={24} r={3.5} fill="#1d1f24" />
		</>,
	},
};

const BARS: Record<string, number> = { macos: 30, tdesktop: 30, weba: 66, webk: 66 };

/** Сколько места корпус занимает вокруг экрана и как скруглён сам экран */
export const frameOf = () => {
	const { settings: s, layout: { land } } = host;
	if (!s.frame) return { pad: even(1), radius: 0 };
	const phone = PHONES[s.device];
	if (!phone) return { pad: { ...even(1), top: BARS[s.device] ?? 30 }, radius: "0 0 10px 10px" };
	const { top: t, right: r, bottom: b, left: l } = phone.bezel, e = EDGE + BUTTON;
	return { pad: land ? { left: t + e, bottom: l + e, right: b + e, top: r + e } : { top: t + e, right: r + e, bottom: b + e, left: l + e }, radius: phone.radius };
};

/** Телефон повёрнут против часовой стрелки: верх оказывается слева */
const turned = (land: boolean, width: number) => land ? { transform: `translateY(${width}px) rotate(-90deg)`, transformOrigin: "0 0" } : undefined;

/** Вырез лежит поверх приложения, как на телефоне */
export const Cutout = () => {
	const { settings: s, layout: l } = host;
	const cutout = s.frame && PHONES[s.device]?.cutout;
	if (!cutout) return null;
	const { width, height } = DEVICES[s.device];
	return <svg className={styles.cutout} width={width} height={height} style={turned(l.land, width)} aria-hidden>{cutout(width)}</svg>;
};

export const Frame = () => {
	const { settings: s, layout: l } = host;
	if (!s.frame) return <div className={styles.outline} />;
	const phone = PHONES[s.device];
	if (!phone) return <WindowFrame />;
	const d = DEVICES[s.device], e = EDGE + BUTTON;
	const w = d.width + phone.bezel.left + phone.bezel.right + 2 * e, h = d.height + phone.bezel.top + phone.bezel.bottom + 2 * e;
	const outer = phone.outer ?? phone.radius + phone.bezel.left + EDGE;
	const button = (x: number) => ([y, size]: [number, number]) => <rect key={`${x}-${y}`} x={x} y={y} width={BUTTON + 4} height={size} rx={2} fill={phone.metal[0]} />;
	return (
		<svg className={styles.body} width={w} height={h} style={turned(l.land, w)} aria-hidden data-testid="frame">
			<defs>
				<linearGradient id="metal" x1="0" x2="1" y1="0" y2="0">
					{[0, 0.02, 0.5, 0.98, 1].map((at, i) => <stop key={at} offset={at} stopColor={phone.metal[i % 2]} />)}
				</linearGradient>
			</defs>
			{phone.left.map(button(0))}
			{phone.right.map(button(w - BUTTON - 4))}
			<rect x={BUTTON} y={BUTTON} width={w - 2 * BUTTON} height={h - 2 * BUTTON} rx={outer} fill="url(#metal)" />
			<rect x={e} y={e} width={w - 2 * e} height={h - 2 * e} rx={outer - EDGE} fill="#050506" />
			{phone.extra?.(w, h)}
		</svg>
	);
};

/** Окно Telegram на компьютере или вкладка браузера с Telegram Web */
const WindowFrame = () => {
	const { settings: s } = host;
	const web = s.device === "weba" || s.device === "webk";
	const lights = <span className={styles.lights}><i /><i /><i /></span>;
	return (
		<div className={styles.windowFrame} data-dark={s.scheme === "dark" || undefined} aria-hidden data-testid="frame">
			{web ? <>
				<div className={styles.tabs}>{lights}<span className={styles.browserTab}>Telegram Web</span></div>
				<div className={styles.address}><span>←</span><span>→</span><span>⟳</span><span className={styles.url}>web.telegram.org/{s.device === "weba" ? "a" : "k"}/</span></div>
			</> : <div className={styles.titleBar}>
				{s.device === "macos" && lights}<b>Telegram</b>{s.device === "tdesktop" && <span className={styles.winButtons}><i>—</i><i>▢</i><i>✕</i></span>}
			</div>}
		</div>
	);
};
