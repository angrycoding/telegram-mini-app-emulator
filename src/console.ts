import type { Conditions } from "./conditions";

/** Снимок значения из приложения: сами объекты через границу фрейма не передать */
export interface Value {
	t: "str" | "prim" | "fn" | "obj" | "arr" | "err" | "el";
	/** Текст примитива или имя класса */
	v: string;
	k?: [string, Value][];
	/** Показано не всё */
	cut?: boolean;
}
export type Level = "log" | "info" | "warn" | "error" | "debug";

/** Поле, в котором стоит курсор: по нему выбирается вид клавиатуры */
export interface Field { mode: string; enter: string; caps: boolean }

/** Мост → эмулятор */
export type FromApp =
	| { applied: number }
	| { hello?: string }
	| { log: Level; args: Value[] }
	| { started: number }
	| { result: number; ok: boolean; value: Value }
	| { names: number; list: string[] }
	| { emit: string; data?: unknown }
	| { field: Field | null; show?: boolean }
	/** Пользователь коснулся страницы */
	| { tap: true }
	/** Приложение вызвало Serverless.call: эмулятор отвечает сам или пропускает запрос на сайт */
	| { serverless: number; name: string; input: unknown }
	| { serverlessMissing: string };
/** Эмулятор → мост */
export type ToApp = { conditions: Conditions; ack: number } | { run: number; code: string } | { complete: number; path: string; prefix: string } | { key: string; android: boolean } | { blur: true } | { serverless: number; status?: number; body?: string };
