/** Шрифт телефона внутри приложения: файлы лежат в расширении, имена это слова, которыми страница просит системный шрифт */
export interface PhoneFont { files: { url: string; range: string }[]; names: string[] }

/** Слова, которые Chrome понимает сам и подменить не даёт, пока они без кавычек */
const GENERIC = /"[^"]*"|'[^']*'|(?<![\w-])(system-ui|sans-serif)(?![\w-])/g;

/** Работает до скриптов приложения. Шрифты, которые оно загрузило само, важнее наших */
export const phoneFonts = ({ files, names }: PhoneFont) => {
	for (const name of names) for (const { url, range } of files)
		document.fonts.add(new FontFace(name, `url("${url}")`, { weight: "100 900", unicodeRange: range }));

	/** system-ui → "system-ui", system-ui: имя в кавычках Chrome ищет среди подключённых шрифтов */
	const quote = (value: string) => value.replace(GENERIC, (all, word?: string) =>
		word && names.includes(word) && !value.includes(`"${word}"`) ? `"${word}", ${word}` : all);
	const fixRule = (rule: CSSRule) => {
		const { style, cssRules } = rule as CSSStyleRule;
		// В @font-face это имя шрифта, а не просьба о нём
		if (style && !(rule instanceof CSSFontFaceRule)) for (const key of ["font-family", ...Array.from(style).filter(k => k.startsWith("--"))]) {
			const before = style.getPropertyValue(key), after = quote(before);
			if (after !== before) style.setProperty(key, after, style.getPropertyPriority(key));
		}
		if (cssRules) for (const inner of Array.from(cssRules)) fixRule(inner);
	};
	const done = new WeakMap<CSSStyleSheet, number>();
	const fixSheets = () => {
		for (const sheet of [...Array.from(document.styleSheets), ...document.adoptedStyleSheets]) {
			try {
				if (done.get(sheet) === sheet.cssRules.length) continue;
				done.set(sheet, sheet.cssRules.length);
				for (const rule of Array.from(sheet.cssRules)) fixRule(rule);
			} catch { /* стили с чужого сайта браузер читать не даёт */ }
		}
	};
	/** Стили в атрибуте style: так их задаёт React */
	const fixInline = (el: Element) => {
		const style = (el as HTMLElement).style as CSSStyleDeclaration | undefined, before = style?.fontFamily;
		if (!before) return;
		const after = quote(before);
		if (after !== before) style!.fontFamily = after;
	};
	const isSheet = (node: Node) => node.nodeName === "STYLE" || node.nodeName === "LINK";
	new MutationObserver(changes => {
		let sheets = false;
		for (const { type, target, addedNodes } of changes) {
			if (type === "attributes") { fixInline(target as Element); continue; }
			sheets ||= isSheet(target);
			for (const node of Array.from(addedNodes)) {
				if (!(node instanceof Element)) continue;
				sheets ||= isSheet(node) || !!node.querySelector("style, link");
				fixInline(node);
				for (const el of Array.from(node.querySelectorAll('[style*="font"]'))) fixInline(el);
			}
		}
		if (sheets) fixSheets();
	}).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
	document.addEventListener("load", event => { if (isSheet(event.target as Node)) fixSheets(); }, true);
	// Библиотеки CSS-in-JS добавляют правила по одному
	const insert = CSSStyleSheet.prototype.insertRule;
	CSSStyleSheet.prototype.insertRule = function (...args) {
		const index = insert.apply(this, args);
		try { fixRule(this.cssRules[index]); } catch { }
		return index;
	};
};
