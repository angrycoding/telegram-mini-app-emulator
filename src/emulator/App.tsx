import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import clsx from "clsx";
import { host } from "./host";
import Device from "./Device";
import { Frame, frameOf } from "./Frame";
import Panel from "./Panel";
import styles from "./index.module.scss";
import { tr } from "./i18n";

const App = () => {
	useSyncExternalStore(host.subscribe, host.getVersion);
	const [address, setAddress] = useState(host.url);
	const stage = useRef<HTMLDivElement>(null);
	const [room, setRoom] = useState({ w: 0, h: 0 });
	const { settings, rt, layout } = host;

	useEffect(() => setAddress(host.url), [host.url]);
	// То же имя, что в шапке приложения. Оно первое: на узкой вкладке видно только начало
	const name = host.url && settings.botName.trim();
	useEffect(() => { document.title = `${name ? `${name} — ` : ""}Mini App Emulator`; }, [name]);
	useEffect(() => {
		const observer = new ResizeObserver(([e]) => setRoom({ w: e.contentRect.width, h: e.contentRect.height }));
		observer.observe(stage.current!);
		return () => observer.disconnect();
	}, []);

	const { pad, radius } = frameOf();
	const width = layout.w + pad.left + pad.right, height = layout.h + pad.top + pad.bottom;
	const [boxW, boxH] = layout.tilted ? [height, width] : [width, height];
	const scale = room.w ? Math.min(1, room.w / boxW, room.h / boxH) : 1;
	const tilt = !layout.tilted ? "" : layout.land ? ` translateX(${height}px) rotate(90deg)` : ` translateY(${width}px) rotate(-90deg)`;

	return (
		<div className={styles.app}>
			<main className={styles.main}>
				<form className={styles.toolbar} onSubmit={e => { e.preventDefault(); if (address.trim()) host.openUrl(address); }}>
					<input aria-label={tr("Адрес приложения")} placeholder="http://localhost:3000" value={address} onChange={e => setAddress(e.target.value)} autoFocus={!host.url} />
					<button type="submit">{tr("Открыть")}</button>
					<button type="button" disabled={!host.url} className={clsx(host.needsRestart && styles.attention)} onClick={() => host.start()}>
						{host.needsRestart ? tr("Перезапустить: настройки изменены") : tr("Перезапустить")}
					</button>
					<button type="button" onClick={() => host.nextTheme()}>
						{tr("Тема:")}{" "}{settings.autoScheme ? tr("системная") : settings.scheme === "dark" ? tr("тёмная") : tr("светлая")}
					</button>
					<button type="button" disabled={!layout.mobile} title={rt.orientationLocked ? tr("Ориентация заблокирована приложением") : undefined}
						onClick={() => host.rotate()}>{tr("Повернуть")}</button>
				</form>
				{host.locked && (
					<div className={styles.access} role="alert">
						<p>{tr("Chrome пока не пускает расширение на {0}. Доступ нужен, чтобы открыть приложение в эмуляторе и подключить к нему Telegram. Отозвать его можно в настройках расширения.", host.locked)}</p>
						<button onClick={() => host.unlock()}>{tr("Разрешить доступ к {0}", host.locked)}</button>
					</div>
				)}
				<div className={styles.stage} ref={stage}>
					<div style={{ width: boxW * scale, height: boxH * scale }}>
						<div style={{ position: "relative", width, height, transform: `scale(${scale})${tilt}`, transformOrigin: "0 0" }}>
							<Frame />
							<div style={{ position: "absolute", left: pad.left, top: pad.top }}><Device scale={scale} radius={radius} /></div>
						</div>
					</div>
				</div>
				<div className={styles.toasts} role="status">
					{host.toasts.map(t => (
						<div key={t.id}>{t.text} {t.link && <a href={t.link} target="_blank" rel="noreferrer">{tr("Открыть")}</a>}</div>
					))}
				</div>
			</main>
			<Panel />
		</div>
	);
};

export default App;
