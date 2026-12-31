---
name: telegram-mini-app-emulator
description: Run and test a Telegram Mini App (Telegram Web App, TMA) locally without a phone, ngrok or a bot. Use to check the BackButton, MainButton, popups, theme, safe area, viewport, on-screen keyboard or initData of a Mini App, to write Playwright tests for it, or to take a screenshot of it as it looks in Telegram.
---

# Telegram Mini App emulator

Opens a web app the way Telegram does. The app keeps its real Telegram SDK; the Telegram client around it is emulated.

## When to use

- The project loads `telegram-web-app.js`, `@tma.js/*` or `@telegram-apps/*`, and you need to see it or test it.
- You changed something that depends on Telegram: buttons, navigation, theme, insets, storage, `initData`.

## When not to use

- Bots without a Mini App.
- Safari bugs on iPhone, real payments, gestures and performance. Tell the user to check these on a phone.
- Unit tests of code that does not touch Telegram.

## See the app

Start the app's dev server first. Works without a display:

```bash
npx telegram-mini-app-emulator --target http://localhost:5173 --screenshot app.png
```

Options: `--device pixel8`, `--theme dark`, `--language de-DE`, `--bot-name "My App"`, `--start-param promo`. With several values, for example `--language ru,de --device pixel8,iphonese`, `--screenshot` takes a folder. Without `--screenshot` it opens a window for the user and keeps running.

## Test the app

```bash
npm install -D telegram-mini-app-emulator @playwright/test
npx playwright install chromium
```

Set `use.baseURL` and `webServer` in `playwright.config.ts`, then:

```ts
import { expect, test } from 'telegram-mini-app-emulator/playwright';

test('Back returns to the list', async ({ telegram }) => {
	const app = await telegram.open('/', { device: 'iphone16pro', theme: 'dark' });
	await app.getByRole('link', { name: 'Details' }).click();
	await telegram.pressBack();
	await expect(telegram.backButton).toBeHidden();
});
```

Also available: `mainButton`, `secondaryButton`, `popup`, `openSettings()` (Settings in the "⋯" menu), `openKeyboard(field)`, `closeKeyboard()`, `setTheme()`, `setSafeArea()`, `setLandscape()`, `events(name?)`, `anotherUser(user?)` for a second phone, `minimize({ sleep: true })` or `minimize({ sleep: 'silent' })` (the server still sees an open connection) and `restore()`, `setOffline()`, `setNetwork('slow')`, `swipe(element, 'down', { flick: true })`, `screenshot({ path })`. Types are in `node_modules/telegram-mini-app-emulator/npm/playwright.d.ts`.

## Common mistakes

| Symptom | Fix |
|---|---|
| `test` has no `telegram` fixture | Import `test` from `telegram-mini-app-emulator/playwright`, not from `@playwright/test` |
| Main or Back button not found in `app` | Telegram draws them outside the page: `telegram.mainButton`, `telegram.pressBack()` |
| "Nothing answers at…" | The dev server is not running or uses another port |
| "the Telegram SDK did not load" | No connection to telegram.org. After one successful download the emulator uses its own copy |
| An element is not where it was after `fill()` | `fill()` opens the on-screen keyboard and the app becomes shorter. Call `telegram.openKeyboard(field)` first, it waits |
| "it never talked to Telegram" | The page does not load the Telegram SDK |
| "Chromium for Playwright is not installed" | `npx playwright install chromium`, on a clean Linux add `--with-deps` |
| The header shows "Test Bot" | Pass the name: `telegram.open('/', { botName: 'My App' })` or `--bot-name "My App"`. Telegram takes it from the bot, not from `<title>` |
| `setLandscape()` does not turn the app | The app called `lockOrientation()`. This is how a real phone behaves |
| Random pauses before screenshots | `telegram.screenshot({ path })` waits until the screen stops changing. For a running countdown, add `wait: false` |
| "impact: light" over the app in a picture | `telegram.open('/', { haptics: false })` |
| Backend rejects `initData` | Pass the token of a test bot: `telegram.open('/', { botToken })` |
| The project mocks `window.Telegram` in development | Turn the mock off: it hides the emulator |

New project: `npx telegram-mini-app-emulator create my-app`.
