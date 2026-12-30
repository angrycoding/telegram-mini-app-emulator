// Сверяет языки эмулятора со списком на сайте переводов Telegram. В обычные тесты не входит: зависит от чужого сайта.
import { readFileSync } from "node:fs";
import path from "node:path";

const source = readFileSync(path.join(import.meta.dirname, "../src/emulator/languages.ts"), "utf8");
const ours = [.../TELEGRAM_LANGS = \[([^\]]+)\]/.exec(source)[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
const page = await (await fetch("https://translations.telegram.org/", { signal: AbortSignal.timeout(20000) })).text();
const found = /"langList":(\[[^\]]+\])/.exec(page);
if (!found) {
	console.error("На странице нет langList: Telegram её переделал, список придётся искать заново");
	process.exit(2);
}
const theirs = JSON.parse(found[1]);
const added = theirs.filter(l => !ours.includes(l)), removed = ours.filter(l => !theirs.includes(l));
if (added.length) console.log("Появились в Telegram:", added.join(", "));
if (removed.length) console.log("Пропали из Telegram:", removed.join(", "));
if (!added.length && !removed.length) console.log(`Списки совпадают: ${ours.length}`);
process.exit(added.length || removed.length ? 1 : 0);
