// Сайт tg-miniapp-emulator.pages.dev: политика, документы для агентов и картинки для README.
// node store/site.mjs, результат в store/site/
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, ".."), out = path.join(import.meta.dirname, "site");
const inline = text => text.replace(/&/g, "&amp;").replace(/</g, "&lt;")
	.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`(.+?)`/g, "<code>$1</code>");
const body = readFileSync(path.join(root, "PRIVACY.md"), "utf8").trim().split(/\n{2,}/).map(block => {
	const heading = /^(#+) (.+)$/.exec(block);
	if (heading) return `<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`;
	if (block.startsWith("- ")) return `<ul>\n${block.split("\n").map(line => `<li>${inline(line.slice(2))}</li>`).join("\n")}\n</ul>`;
	return `<p>${inline(block)}</p>`;
}).join("\n");
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "privacy.html"), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Privacy policy: Unofficial Telegram Mini App Emulator</title>
<style>
:root { color-scheme: light dark; }
body { max-width: 680px; margin: 0 auto; padding: 32px 20px 64px; font: 17px/1.6 system-ui, sans-serif; color: light-dark(#1f1633, #ece8f5); background: light-dark(#fff, #17131f); }
h1 { font-size: 32px; line-height: 1.2; }
h2 { margin: 36px 0 8px; font-size: 21px; }
li { margin: 6px 0; }
code { font-size: .9em; }
</style>
</head>
<body>
${body}
</body>
</html>
`);
writeFileSync(path.join(out, "_redirects"), "/ https://www.npmjs.com/package/telegram-mini-app-emulator 302\n");
cpSync(path.join(import.meta.dirname, "images/en"), path.join(out, "images/en"), { recursive: true });
for (const [from, to] of [["images/icon-128.png", "images/icon-128.png"], ["README.md", "readme.md"], ["llms.txt", "llms.txt"], ["skills/telegram-mini-app-emulator/SKILL.md", "skill.md"]])
	copyFileSync(path.join(root, from), path.join(out, to));
