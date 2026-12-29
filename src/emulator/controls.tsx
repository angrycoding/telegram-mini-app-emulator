import { ReactNode } from "react";
import { host, Settings } from "./host";
import styles from "./index.module.scss";

export const set = (patch: Partial<Settings>) => host.setSettings(patch);

export const Field = ({ label, children }: { label: string; children: ReactNode }) => <label className={styles.field}><span>{label}</span>{children}</label>;
export const Text = ({ label, value, onChange, ...rest }: { label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string }) =>
	<Field label={label}><input value={value} onChange={e => onChange(e.target.value)} {...rest} /></Field>;
export const Num = ({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) =>
	<Field label={label}><input type="number" step="any" value={value} onChange={e => onChange(Number(e.target.value))} /></Field>;
export const CheckBox = ({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) =>
	<label className={styles.check}><input type="checkbox" checked={value} onChange={e => onChange(e.target.checked)} />{label}</label>;
export const Select = ({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) =>
	<Field label={label}><select value={value} onChange={e => onChange(e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>;
