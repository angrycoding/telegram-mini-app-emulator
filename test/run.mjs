// Запускает e2e.mjs в нескольких браузерах сразу
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

// Официальный SDK в репозитории не храним: он принадлежит Telegram. Чтобы обновить, удалите файл
const SDK = path.join(import.meta.dirname, "fixtures/telegram-web-app.js");
if (!existsSync(SDK)) {
	const response = await fetch("https://telegram.org/js/telegram-web-app.js");
	if (!response.ok) throw new Error(`Не удалось скачать SDK Telegram: HTTP ${response.status}`);
	mkdirSync(path.dirname(SDK), { recursive: true });
	writeFileSync(SDK, await response.text());
}

const SHARDS = 3;
const file = path.join(import.meta.dirname, "e2e.mjs");
const codes = await Promise.all(Array.from({ length: SHARDS }, (_, i) => new Promise(done =>
	spawn(process.execPath, [file, `${i + 1}/${SHARDS}`, ...process.argv.slice(2)], { stdio: "inherit" }).on("close", done))));
const ok = codes.every(c => c === 0);
console.log(ok ? "Все тесты прошли" : "Есть упавшие тесты");
process.exit(ok ? 0 : 1);
