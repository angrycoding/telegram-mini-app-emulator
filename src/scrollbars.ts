// Полосы прокрутки как на телефоне: поверх страницы, без своей ширины, видны только во время прокрутки.
// Рисуем их отдельным слоем и сами элементы приложения не трогаем; пока ничего не крутится, слоя в странице нет.

const LOOK = {
	ios: { size: 3, gap: 3, end: 3, min: 36, radius: 1.5, wait: 700, fade: 250 },
	android: { size: 4, gap: 2, end: 2, min: 18, radius: 0, wait: 500, fade: 300 },
};

// Стандартные scrollbar-width и scrollbar-color включают обычную полосу с шириной, поэтому их отменяем.
// Полосы, которые приложение нарисовало само (::-webkit-scrollbar), Android показывает, а iOS нет.
const CSS_RULES = {
	ios: "* { scrollbar-width: auto !important; scrollbar-color: auto !important; } *::-webkit-scrollbar { width: 0 !important; height: 0 !important; }",
	android: "* { scrollbar-width: auto !important; scrollbar-color: auto !important; } @layer { ::-webkit-scrollbar { width: 0; height: 0; } }",
};

interface Bars { x: HTMLElement; y: HTMLElement; timer: number }

export const phoneScrollbars = (phone: "ios" | "android") => {
	const look = LOOK[phone];
	const sheet = new CSSStyleSheet();
	sheet.replaceSync(CSS_RULES[phone]);
	const adopt = (root: Document | ShadowRoot) => { if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets.push(sheet); };

	const layer = document.createElement("tg-emulator-scrollbars"), inside = layer.attachShadow({ mode: "closed" });
	layer.setAttribute("aria-hidden", "true");
	layer.popover = "manual";
	for (const [name, value] of Object.entries({ all: "initial", position: "fixed", inset: "0", width: "auto", height: "auto", margin: "0", padding: "0", border: "0", background: "none", overflow: "hidden", "pointer-events": "none" })) layer.style.setProperty(name, value, "important");

	const active = new Map<Element, Bars>();

	/** Полосу не рисуем, если приложение её спрятало или нарисовало свою */
	const nativeOnly = (el: Element) => {
		const on = el === document.scrollingElement ? [document.documentElement, document.body] : [el];
		const root = el.getRootNode();
		const own = root instanceof ShadowRoot || root instanceof Document ? root : document;
		// Что задумало приложение, видно только без нашего правила. До отрисовки дело не доходит
		sheet.disabled = true;
		try {
			return !on.some(e => {
				if (!e) return false;
				const bar = getComputedStyle(e, "::-webkit-scrollbar");
				return getComputedStyle(e).scrollbarWidth === "none" || bar.display === "none" || bar.width === "0px" || phone === "android" && parseFloat(bar.width) > 0;
			});
		} finally {
			sheet.disabled = false;
			adopt(own);
		}
	};

	const parentOf = (el: Element) => el.assignedSlot ?? el.parentElement ?? (el.getRootNode() as ShadowRoot).host;

	/** Видимая часть элемента: сам он может быть обрезан другими */
	const visible = (el: Element) => {
		if (el === document.scrollingElement) return { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
		const r = el.getBoundingClientRect();
		const box = { left: r.left + el.clientLeft, top: r.top + el.clientTop, right: r.left + el.clientLeft + el.clientWidth, bottom: r.top + el.clientTop + el.clientHeight };
		return box;
	};
	const clipOf = (el: Element) => {
		const clip = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
		if (el === document.scrollingElement) return clip;
		for (let p: Element | null | undefined = parentOf(el); p && p !== document.body && p !== document.documentElement; p = parentOf(p)) {
			if (getComputedStyle(p).overflow === "visible") continue;
			const b = visible(p);
			clip.left = Math.max(clip.left, b.left); clip.top = Math.max(clip.top, b.top); clip.right = Math.min(clip.right, b.right); clip.bottom = Math.min(clip.bottom, b.bottom);
		}
		return clip;
	};

	const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })!;
	/** iOS берёт тёмную полосу на светлом фоне и светлую на тёмном */
	const color = (el: Element) => {
		if (phone === "android") return "rgb(128 128 128 / .6)";
		for (let e: Element | null | undefined = el; e; e = parentOf(e)) {
			canvas.clearRect(0, 0, 1, 1);
			canvas.fillStyle = getComputedStyle(e).backgroundColor;
			canvas.fillRect(0, 0, 1, 1);
			const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
			if (a > 127) return r * .299 + g * .587 + b * .114 > 127 ? "rgb(0 0 0 / .38)" : "rgb(255 255 255 / .5)";
		}
		return /dark/.test(getComputedStyle(document.documentElement).colorScheme) ? "rgb(255 255 255 / .5)" : "rgb(0 0 0 / .38)";
	};

	const place = (el: Element, bars: Bars) => {
		const style = getComputedStyle(el), page = el === document.scrollingElement;
		const box = visible(el), clip = clipOf(el), background = color(el);
		const can = (overflow: string) => page ? overflow !== "hidden" : /auto|scroll/.test(overflow);
		const tall = can(style.overflowY) && el.scrollHeight > el.clientHeight + 1, wide = can(style.overflowX) && el.scrollWidth > el.clientWidth + 1;
		const rtl = style.direction === "rtl", { size, gap, end, min } = look;
		const draw = (bar: HTMLElement, on: boolean, left: number, top: number, width: number, height: number) => {
			bar.hidden = !on;
			bar.style.cssText = `position:absolute;border-radius:${look.radius}px;background:${background};transition:opacity ${look.fade}ms linear;opacity:${bar.style.opacity || 1};left:${left}px;top:${top}px;width:${width}px;height:${height}px;`
				+ (on ? `clip-path:inset(${Math.max(0, clip.top - top)}px ${Math.max(0, left + width - clip.right)}px ${Math.max(0, top + height - clip.bottom)}px ${Math.max(0, clip.left - left)}px)` : "display:none");
		};
		const part = (space: number, view: number, full: number, at: number) => {
			const length = Math.min(space, Math.max(min, space * view / full));
			return { length, from: (space - length) * Math.min(1, Math.max(0, Math.abs(at) / (full - view))) };
		};
		const corner = tall && wide ? size + gap : 0;
		const y = part(box.bottom - box.top - end * 2 - corner, el.clientHeight, el.scrollHeight, el.scrollTop);
		draw(bars.y, tall && y.length > 0, rtl && !page && phone === "ios" ? box.left + gap : box.right - gap - size, box.top + end + y.from, size, y.length);
		const x = part(box.right - box.left - end * 2 - corner, el.clientWidth, el.scrollWidth, el.scrollLeft);
		draw(bars.x, wide && x.length > 0, rtl ? box.right - end - x.length - x.from : box.left + end + x.from, box.bottom - gap - size, x.length, size);
	};

	const drop = (el: Element) => {
		const bars = active.get(el);
		if (!bars) return;
		clearTimeout(bars.timer);
		bars.x.remove(); bars.y.remove();
		active.delete(el);
		if (!active.size) layer.remove();
	};

	let frame = 0;
	/** Пока полоса видна, она держится за свой элемент, даже если тот сам едет вместе со страницей */
	const follow = () => {
		for (const [el, bars] of active) if (el.isConnected) place(el, bars); else drop(el);
		frame = active.size ? requestAnimationFrame(follow) : 0;
	};

	const show = (el: Element) => {
		let bars = active.get(el);
		if (!bars) {
			if (!nativeOnly(el)) return;
			bars = { x: document.createElement("div"), y: document.createElement("div"), timer: 0 };
			bars.x.dataset.axis = "x"; bars.y.dataset.axis = "y";
			inside.append(bars.x, bars.y);
			active.set(el, bars);
		}
		if (!layer.isConnected) {
			document.documentElement.append(layer);
			// Верхний слой браузера: полосы видны и над <dialog>
			layer.showPopover();
		}
		const both = [bars.x, bars.y], restart = bars;
		for (const bar of both) bar.style.opacity = "1";
		clearTimeout(bars.timer);
		bars.timer = window.setTimeout(() => {
			for (const bar of both) bar.style.opacity = "0";
			restart.timer = window.setTimeout(drop, look.fade, el);
		}, look.wait);
		place(el, bars);
		frame ||= requestAnimationFrame(follow);
	};

	const onScroll = (event: Event) => {
		const el = event.target instanceof Document ? document.scrollingElement : event.target as Element;
		if (el instanceof Element) show(el);
	};
	const watch = (root: Document | ShadowRoot) => { adopt(root); root.addEventListener("scroll", onScroll, { capture: true, passive: true }); };

	watch(document);
	// Приложение может заменить весь список стилей своим
	for (const type of ["DOMContentLoaded", "load"]) window.addEventListener(type, () => adopt(document));
	// Прокрутка внутри shadow DOM наружу не видна
	const attachShadow = Element.prototype.attachShadow;
	Element.prototype.attachShadow = function (init) {
		const root = attachShadow.call(this, init);
		queueMicrotask(() => watch(root));
		return root;
	};
};
