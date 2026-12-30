// Сообщает эмулятору номер фрейма приложения: без него Chrome не даёт вставить туда стиль (см. emulator/fonts.ts).
// Мосту расширение недоступно, поэтому это отдельный скрипт в изолированном мире.
if (window.parent !== window && window.parent === window.top && location.ancestorOrigins[0] === `chrome-extension://${chrome.runtime.id}`)
	chrome.runtime.sendMessage({ appFrame: true }).catch(() => { /* эмулятор ответа не шлёт */ });

export { }
