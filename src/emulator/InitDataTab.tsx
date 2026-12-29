import { useEffect, useState } from "react";
import clsx from "clsx";
import { host } from "./host";
import { botId, buildInitData, Check, checkInitData, emulatorKey, generateInitData, hasInitData, LAUNCH_MODES, parseInitData, serialize, signFields } from "./launch";
import { CheckBox, Field, Select, set, Text } from "./controls";
import styles from "./index.module.scss";
import { tr } from "./i18n";

const pretty = (v: string) => {
	try { return JSON.stringify(JSON.parse(v), null, 2); } catch { return v; }
};
const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => host.toast(tr("Скопировано: {0}", what)));
const ago = (s: number) => s < 60 ? tr("только что") : s < 3600 ? tr("{0} мин назад", Math.floor(s / 60)) : tr("{0} ч назад", Math.floor(s / 3600));

const InitDataTab = () => {
	const s = host.settings, canWrite = host.data.writeAccess;
	const [raw, setRaw] = useState("");
	const [check, setCheck] = useState<Check | null>(null);
	const [publicKey, setPublicKey] = useState("");

	useEffect(() => { emulatorKey().then(k => setPublicKey(k.publicHex)); }, []);
	useEffect(() => {
		let live = true;
		(async () => {
			const data = await buildInitData(s, canWrite);
			const result = data ? await checkInitData(data, s) : null;
			if (live) { setRaw(data); setCheck(result); }
		})();
		return () => { live = false; };
	}, [s, canWrite]);

	const fields = parseInitData(raw);
	const edit = (next: Record<string, string>) => set({ initData: serialize(next) });
	const resign = async (patch: Record<string, string> = {}) => edit(await signFields({ ...parseInitData(host.settings.initData), ...patch }, host.settings));

	return <>
		<Select label={tr("Источник")} value={s.manualInitData ? "manual" : "auto"} options={[["auto", tr("генерировать")], ["manual", tr("ввести вручную")]]}
			onChange={async v => {
				// Ручной ввод начинается с текущих сгенерированных данных, а не с пустого поля
				const initData = s.initData || await generateInitData(host.settings, canWrite);
				set({ manualInitData: v === "manual", initData });
			}} />
		{!s.manualInitData && <>
			<Select label={tr("Возраст auth_date")} value={String(s.authAge)} onChange={v => set({ authAge: Number(v) })}
				options={[["0", tr("сейчас")], ["3600", tr("час назад")], ["90000", tr("25 часов назад")], ["2592000", tr("30 дней назад")]]} />
			<CheckBox label={tr("Испортить hash (бэкенд должен отказать)")} value={s.badHash} onChange={badHash => set({ badHash })} />
			<CheckBox label={tr("Испортить signature")} value={s.badSignature} onChange={badSignature => set({ badSignature })} />
			{!hasInitData(s.launchMode) && <p className={styles.hint}>{tr("При запуске «")}{LAUNCH_MODES[s.launchMode]}{tr("» Telegram передаёт пустой initData. Способ запуска меняется на вкладке «Запуск».")}</p>}
		</>}

		{s.manualInitData && <>
			<textarea aria-label={tr("Строка initData")} rows={6} spellCheck={false} value={s.initData} onChange={e => set({ initData: e.target.value })} />
			<div className={styles.row}>
				<button onClick={() => resign()}>{tr("Подписать")}</button>
				<button onClick={() => resign({ auth_date: String(Math.floor(Date.now() / 1000)) })}>{tr("Обновить дату и подписать")}</button>
				<button onClick={async () => set({ initData: await generateInitData(host.settings, canWrite) })}>{tr("Сгенерировать заново")}</button>
			</div>
		</>}

		{check && <p className={clsx(styles.verdict, (!check.hash || !check.signedBy) && styles.bad)} data-testid="verdict">
			{check.hash ? tr("hash верный") : tr("hash неверный")}{!s.botToken && tr(" (токен бота не задан, подписано тестовым)")}.{" "}
			{check.signedBy ? tr("signature верная: {0}", check.signedBy) : tr("signature неверная")}.{" "}
			{check.age !== null && tr("Дата: {0}.", ago(check.age))}
		</p>}

		{raw && <>
			<h3>{tr("Поля")}</h3>
			{Object.entries(fields).map(([k, v]) => s.manualInitData
				? <Field key={k} label={k}><textarea aria-label={k} rows={v.length > 40 ? 3 : 1} spellCheck={false} value={v} onChange={e => edit({ ...fields, [k]: e.target.value })} /></Field>
				: <div key={k} className={styles.initField}><b>{k}</b><pre>{pretty(v)}</pre></div>)}
			<button onClick={() => copy(raw, "initData")}>{tr("Копировать initData")}</button>
		</>}

		<h3>{tr("Ключ для проверки signature")}</h3>
		<p className={styles.hint}>{tr("В режиме разработки подставьте этот публичный ключ в бэкенд вместо ключа Telegram. В продакшен он попасть не должен.")}</p>
		<code className={styles.key} data-testid="public-key">{publicKey}</code>
		<button onClick={() => copy(publicKey, tr("публичный ключ"))}>{tr("Копировать ключ")}</button>
		{s.botToken ? <p className={styles.hint}>{tr("bot_id для проверки:")}{" "}{botId(s)}{" "}{tr("(из токена)")}</p>
			: <Text label="bot_id" value={s.botId} onChange={v => set({ botId: v.replace(/\D/g, "") })} />}
	</>;
};

export default InitDataTab;
