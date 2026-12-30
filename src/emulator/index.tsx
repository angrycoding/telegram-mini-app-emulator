import { createRoot } from "react-dom/client";
import App from "./App";
import { host } from "./host";
import { telegramLang } from "./languages";
import { DEVICES } from "./presets";

window.addEventListener("message", host.receive);
chrome.runtime.onMessage.addListener((message, sender) => { void host.appFrame(message, sender); });
// Отсюда эмулятором управляют тесты и команда из npm/. Приложению во фрейме это недоступно: у него другой origin
Object.assign(window, { telegramEmulator: { host, devices: DEVICES, telegramLang } });
const url = new URLSearchParams(location.search).get("url");
if (url) host.openUrl(url);
createRoot(document.getElementById("root")!).render(<App />);
