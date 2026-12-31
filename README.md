<p align="center"><img src="https://tg-miniapp-emulator.pages.dev/images/icon-128.png" width="96" alt=""></p>
<h1 align="center">Unofficial Telegram Mini App Emulator</h1>

[![CI](https://github.com/angrycoding/telegram-mini-app-emulator/actions/workflows/ci.yml/badge.svg)](https://github.com/angrycoding/telegram-mini-app-emulator/actions/workflows/ci.yml)

Test Telegram Mini Apps on your computer: no phone, no ngrok, no bot. The emulator opens your local app the way Telegram does, with a phone screen, the Main and Back buttons, themes, safe areas and an on-screen keyboard. Click through it by hand or test it with Playwright. Your app keeps its own real Telegram SDK: nothing in it is mocked.

![An app running in the emulator with the console open](https://tg-miniapp-emulator.pages.dev/images/en/1-console.png)

> Not affiliated with or endorsed by Telegram.

## Quick start

**In your own Chrome:** install the [extension from the Chrome Web Store](https://chromewebstore.google.com/detail/glkioibfjjgphedhchhldbddooffpgof), open your app and click its icon. Nothing else is needed.

**From the command line, for tests and CI:** you need Node.js 20.19 or newer. Start your app, then run:

```bash
npx telegram-mini-app-emulator --target http://localhost:5173
```

A Chromium window opens with your app inside. The first run downloads Chromium. Your page must load the [Telegram SDK](https://core.telegram.org/bots/webapps#initializing-mini-apps), as it does in production.

No app yet? Create one with React, Vite, [glidestack](https://github.com/angrycoding/glidestack) and ready tests:

```bash
npx telegram-mini-app-emulator create my-app
cd my-app
npm install
npx playwright install chromium
npm test
```

No display, for example on a server or in an AI agent's sandbox? Take a picture instead:

```bash
npx telegram-mini-app-emulator --target http://localhost:5173 --screenshot app.png
```

Pictures for several languages, devices and themes come from one command. Each one starts with clean storage and gets its own file, such as `shots/pixel8-de.png`:

```bash
npx telegram-mini-app-emulator --target http://localhost:5173 --language ru,de,fi --device pixel8,iphonese --screenshot shots
```

Run it with `--help` to see the options for the device, theme, language, bot name and start parameter.

## Test with Playwright

```bash
npm install -D telegram-mini-app-emulator @playwright/test
npx playwright install chromium
```

`playwright.config.ts`, with the command and port of your app:

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'tests',
	use: { baseURL: 'http://localhost:5173' },
	webServer: { command: 'npm run dev', url: 'http://localhost:5173', reuseExistingServer: true },
});
```

`tests/telegram.spec.ts`. This one works with any app that loads the Telegram SDK:

```ts
import { expect, test } from 'telegram-mini-app-emulator/playwright';

test('runs inside Telegram', async ({ telegram }) => {
	const app = await telegram.open('/', { device: 'pixel8', theme: 'light', startParam: 'promo_42' });
	const webApp = (path: string) => app.locator('body').evaluate((_, key) => (window as any).Telegram.WebApp[key], path);

	expect(await webApp('platform')).toBe('android');
	expect((await webApp('initDataUnsafe')).start_param).toBe('promo_42');

	await telegram.setTheme('dark');
	await expect.poll(() => webApp('colorScheme')).toBe('dark');

	await telegram.setSafeArea({ top: 50, bottom: 20 });
	await expect.poll(() => webApp('safeAreaInset')).toMatchObject({ top: 50, bottom: 20 });
});
```

Run it with `npx playwright test`. Then test your own screens: `app` finds elements like a Playwright page does.

| | |
|---|---|
| `telegram.open(path, options)` | Opens the app and returns `app`. Options: `device`, `theme`, `language`, `version`, `startParam`, `mode`, `user`, `botName`, `botToken`, `safeArea`, `contentSafeArea`, `haptics` |
| `telegram.mainButton`, `secondaryButton`, `backButton` | Telegram's buttons, as locators |
| `telegram.pressBack()` | Presses Back. Fails if the app does not show the button |
| `telegram.openSettings()` | Opens the "⋯" menu and presses Settings. Fails if the app does not show it with `SettingsButton.show()` |
| `telegram.popup` | Popup, alert, confirm or permission request, as a locator |
| `telegram.openKeyboard(field)`, `closeKeyboard()` | Taps the field and waits for the on-screen keyboard; hides it. `fill()` opens the keyboard too, but does not wait: before you measure positions or take a picture, call `openKeyboard()` first |
| `telegram.setTheme()`, `setSafeArea()`, `setLandscape()` | Change the phone while the app is running. `setLandscape()` turns the phone, and an app that called `lockOrientation()` stays as it was |
| `telegram.anotherUser(user?)` | A second phone with its own browser, storage and user. Has everything `telegram` has |
| `telegram.minimize({ sleep })`, `restore()` | Minimizes the app and opens it again. With `sleep: true` timers stop, and requests and WebSockets are cut, as when the phone suspends the app. With `sleep: "silent"` the server is not told: it sees an open connection that no longer answers |
| `telegram.setOffline()`, `setNetwork("slow")` | No internet, or every request of the app waits 2 seconds. `setNetwork("online")` turns it back on |
| `telegram.swipe(element, direction, options)` | A slow drag, or a quick flick with `flick: true`. Options: `distance`, `position`. At the edge of the app the finger stops and is lifted |
| `telegram.screenshot({ path })` | A picture of the phone once the app has loaded and stopped moving. `wait: false` takes it at once, for example of a countdown. Pass `haptics: false` to `open()` to keep the vibration label out of it |
| `telegram.events(name?)` | Messages between the app and Telegram, for example `web_app_trigger_haptic_feedback` |
| `telegram.device` | The phone screen, for screenshots |

Each test gets a clean browser. `telegram-web-app.js` is downloaded from telegram.org once a day and kept on your computer, so tests also run while telegram.org is not available. Calling `open()` again in the same test restarts the app and keeps its cloud storage.

### Two users in one test

```js
test('a friend joins the game', async ({ telegram }) => {
	await telegram.open('/');
	const friend = await telegram.anotherUser({ first_name: 'Anna' });
	const app = await friend.open('/', { startParam: 'game42' });
	await expect(app.getByText('Your turn')).toBeVisible();
});
```

If your backend checks `initData`, pass the same `botToken` to both `open()` calls.

## FAQ

### How do I test the Telegram BackButton locally?

```ts
await app.getByRole('link', { name: 'Details' }).click();
await telegram.pressBack();
await expect(telegram.backButton).toBeHidden(); // back on the first screen
```

With [glidestack](https://github.com/angrycoding/glidestack) the button needs one line in the app: `connectTelegram()`. It then follows the page stack by itself.

### How do I click the MainButton in a test?

Telegram draws it outside your page, so use `telegram.mainButton.click()` rather than `app.getByRole()`.

### How do I test safe areas?

Call `telegram.setSafeArea({ top: 50, bottom: 34 })`. It changes `safeAreaInset`, the `--tg-safe-area-inset-*` variables and sends `safeAreaChanged`. By default the insets come from the chosen device.

### How do I check that the keyboard does not cover a field?

```ts
await telegram.openKeyboard(app.getByLabel('Name'));
await expect(app.getByLabel('Name')).toBeInViewport({ ratio: 1 });
```

### Do I need a bot, ngrok or HTTPS?

No. `http://localhost` is enough. `initData` is signed with a test token. If your backend checks it, pass the token of a test bot as `botToken`.

### Does it work with `@tma.js/sdk` or `@telegram-apps/sdk`?

It works at the protocol level, below any SDK. The official SDK and `@tma.js/bridge` are covered by the tests of this project.

### Does it work in CI?

Yes. Run `npx playwright install --with-deps chromium` first.

### Can I use it in my own Chrome?

Yes, [install the extension](https://chromewebstore.google.com/detail/glkioibfjjgphedhchhldbddooffpgof). See [Chrome extension](#chrome-extension).

## Features

- **The whole client protocol.** Main, secondary, back and settings buttons, popups, QR scanner, invoices, fullscreen, safe areas, cloud, device and secure storage, biometrics, location, motion sensors, home screen shortcuts, stories, file downloads and Serverless calls.
- **Works with any SDK.** `telegram-web-app.js`, `@tma.js/*` and others: nothing is replaced inside your app.
- **Valid `initData`.** Signed with your bot token, for every way an app can be launched. You can also make it expired, break its signature or edit any field.
- **Awkward cases on demand.** Denied permissions, failed payments, old Mini Apps versions, a new phone, a missing sensor.
- **Bad network and sleep.** Turn the internet off, slow it down, or let a minimized app fall asleep and lose its connection, from the panel or from a test.
- **Real client rules.** For example, links open only after a tap, as in Telegram for Android and iOS.
- **A console inside the app.** Runs JavaScript in the app's context, with logs, errors, protocol events, completion and short docs for Telegram methods.
- **Devices.** iPhone, Pixel, Galaxy and Poco with their frames, plus Telegram Desktop, macOS, Web A and Web K. Rotation, rotation lock, theme, any of the 79 languages Telegram is translated into, with regional formats where Chrome knows them, and a working on-screen keyboard with emoji.
- **Phone fonts.** On Android, system fonts and pages without a font of their own use Roboto. On iPhone, system fonts use San Francisco on a Mac and the similar Inter elsewhere. Fonts your app loads itself are not touched.
- **Easy to tell tabs apart.** The browser tab shows the same name as the app's header. Set it in the bot settings.
- **Your real bot, if you want.** Call Bot API methods and deliver Mini App events to your bot's code.

| | |
|---|---|
| ![Popup on Android](https://tg-miniapp-emulator.pages.dev/images/en/2-popup.png) | ![On-screen keyboard in the dark theme](https://tg-miniapp-emulator.pages.dev/images/en/3-keyboard.png) |
| ![initData editor](https://tg-miniapp-emulator.pages.dev/images/en/4-initdata.png) | ![Storage and Serverless answers](https://tg-miniapp-emulator.pages.dev/images/en/5-data.png) |

## What to check in real Telegram

The emulator covers the protocol between your app and Telegram: buttons, popups, theme, viewport, insets, storage, permissions, `initData`. Before a release, check these on a phone: Safari bugs on iPhone, the real keyboard, gestures, performance and payments.

- The engine is always Chromium, so Safari bugs on iPhone will not show up.
- The `signature` field is signed with the emulator's key, not Telegram's. Its public key is on the **initData** tab. The `hash` made with your bot token is real.
- Custom emoji on buttons are shown as ◆.
- Stories and shared messages are not published, and invoices are not charged.
- Insets, theme colors, keyboard height, device frames and some error codes are approximate.
- Apple does not allow shipping San Francisco, so on Windows and Linux the iPhone uses Inter: text width is close but not exact. A page without a font of its own gets a serif font on iPhone, as in Safari.
- To apply phone fonts, the emulator rewrites `system-ui` in your styles as `"system-ui", system-ui`, so `getComputedStyle` shows both. Stylesheets loaded from another domain without CORS keep the computer's `system-ui`.
- On-screen keyboard events have `isTrusted: false`, and there is no autocorrect or composition.
- Swiping down works on the header but not inside the page.
- Real Telegram hides the Android navigation bar in fullscreen; the emulator always shows it.
- The main button appears immediately when launched from the attachment menu, without waiting for the first tap.
- `window.top` still points to the emulator, because the browser does not allow overriding it.
- Chrome cannot format dates and numbers in some languages, for example Belarusian or Georgian. The language code is still correct.
- Web Workers see Chrome's own language, not the emulated one. They also keep working when the app sleeps or is offline, and so do service workers, WebRTC and `EventSource` connections that are already open.
- A slow network delays `fetch`, `XMLHttpRequest` and WebSocket messages, not images and scripts. Without internet, the extension blocks images and scripts only from sites it has access to.
- Without internet, requests fail even if a service worker could answer from its cache. The hot reload connections of Vite and Next.js are left alone.
- With `sleep: "silent"`, the browser itself still answers WebSocket ping frames, which JavaScript cannot stop. A server that relies on them will think the app is alive for longer than with a real phone. Pings sent as ordinary messages go unanswered, as they should.
- `telegram.swipe()` moves the mouse, so an app that listens only to `touchstart` does not react.
- If a site's CSP forbids `eval`, console commands do not run.
- User-Agent and language headers are changed only for requests to sites the extension has access to.

## Chrome extension

To use the emulator in your own Chrome, version 137 or newer, [install it from the Chrome Web Store](https://chromewebstore.google.com/detail/glkioibfjjgphedhchhldbddooffpgof). Then open your app and click the extension icon. Click it again to return to the normal page.

The store reviews every update, so it can be a few versions behind npm. For the latest one, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `node_modules/telegram-mini-app-emulator/dist`.

To try it without an app of your own, use [Habits](https://tg-habits-demo.pages.dev), the starter app from this package. It also runs in Telegram: [@tg_miniapp_emulator_demo_bot](https://t.me/tg_miniapp_emulator_demo_bot).

### Permissions

| Permission | Why |
|---|---|
| Access to `localhost` | Opens your local app in the emulator and connects the emulated client to it |
| Access to other sites | Not granted on install. Requested one site at a time, when you open an app there |
| Access to `api.telegram.org` | Calls Bot API methods if you enter a bot token |
| `scripting` | Starts the bridge before your app's own scripts and sets the phone's default font. It does nothing outside the emulator |
| `declarativeNetRequestWithHostAccess` | Sets the User-Agent and language, and lifts the framing ban, in the emulator tab only |
| `activeTab` | Reads the address of the current tab when you click the icon |
| `storage` | Keeps settings for each app |

There is no analytics. Bot tokens stay in the browser's memory until it closes and are not written to disk. See the [privacy policy](https://tg-miniapp-emulator.pages.dev/privacy).

The `npx` command and the Playwright helper use a separate browser of their own, where access to all sites is granted from the start.

## Connecting a real bot

Use a test bot and enter its token on the **Bot** tab. Calls are real: `sendMessage` sends a message in Telegram.

The header then shows the bot's name in the user's language, as set with [`setMyName`](https://core.telegram.org/bots/api#setmyname). Without a token, type any name on the same tab, pass `botName` in a test, or add `--bot-name "My App"` to the command.

`sendData`, contacts, write access, chat selection and text messages can also reach your bot's code as regular updates:

- **Webhook:** choose webhook delivery, and updates go straight to its address. Payments and `answerWebAppQuery` are not available this way.
- **Long polling:** needs a small proxy on Cloudflare Workers, found in `proxy/`.

```bash
cd proxy && yarn && npx wrangler login && yarn deploy
```

Enter the printed address on the **Bot** tab, or build it in with `PROXY_URL=https://….workers.dev yarn build`. Then replace `https://api.telegram.org` with it in your bot:

| Library | Setting |
|---|---|
| aiogram 3 | `AiohttpSession(api=TelegramAPIServer.from_base("https://….workers.dev"))` |
| grammY | `new Bot(token, { client: { apiRoot: "https://….workers.dev" } })` |
| Telegraf | `new Telegraf(token, { telegram: { apiRoot: "https://….workers.dev" } })` |

If your Mini App backend calls `answerWebAppQuery`, `createInvoiceLink` or `savePreparedInlineMessage`, point it at the proxy too. The full payment flow then works, and no money is charged.

The bot token and all bot requests pass through the proxy. It does not store the token. It keeps unconfirmed updates, invoices and prepared messages, and deletes them after a week without use. To run it on your own machine, use `cd proxy && yarn && yarn dev`; the address is `http://localhost:8081`.

## Development

| Path | Contents |
|---|---|
| `src/bridge.ts` | Runs before the app's scripts and provides the native or web transport, the console and the keyboard |
| `src/emulator/host.ts` | The emulated Telegram client: protocol methods, state, permissions |
| `src/emulator/launch.ts` | Launch parameters and `initData` signing |
| `src/emulator/network.ts` | Site access and request headers |
| `src/emulator/*.tsx` | Device, frames, keyboard and the developer panel |
| `proxy/` | Cloudflare Worker for bots on long polling |
| `store/` | Chrome Web Store texts, screenshots and the site |
| `npm/` | The `npx` command and the Playwright helper |
| `demo/` | Habits: the demo and the starter app |
| `skills/`, `llms.txt` | Short docs for AI agents |

To add a protocol method, put its version in `RELEASES` in `presets.ts` and a branch in `Host.handle`.

The interface follows Chrome's language: Russian or English. Source strings are written in Russian as `tr("…")`, and their translations live in `src/emulator/en.ts`. A missing translation fails the type check.

```bash
(cd proxy && yarn)
yarn typecheck
yarn build && yarn test
yarn test:package
```

Tests run the built extension in a real Chromium. Set `CHROMIUM_PATH` to use your own browser. The first run downloads the official SDK from telegram.org. `yarn test:package` packs the npm package and follows this README in empty folders.

## Changelog

See [what changed in each version](https://github.com/angrycoding/telegram-mini-app-emulator/blob/master/CHANGELOG.md).

## Support the project

If the emulator is useful to you, a star helps other people find it. You can also [sponsor me on GitHub](https://github.com/sponsors/angrycoding) ❤️ or donate in crypto:

| Coin     | Network           | Address                                            |
| -------- | ----------------- | -------------------------------------------------- |
| **BTC**  | Bitcoin           | `bc1q9yqu9c3txnsc7jm485lpyn5a4fmjwz7p4ay8s8`       |
| **ETH**  | Ethereum          | `0xdaA3D5D388A0E92FfaA76B72597F33e9D38E5783`       |
| **USDT** | Ethereum (ERC-20) | `0xdaA3D5D388A0E92FfaA76B72597F33e9D38E5783`       |
| **USDT** | TON               | `UQDQR5ZmeVGIUFZB0KB3BXJMso9G4ffAJt0zylQegt4F-cC1` |

> ⚠️ Send each coin **only on the network listed**, or the funds may be lost. Please don't send NFTs.

## License

MIT. The bundled Roboto and Inter fonts are under the SIL Open Font License, see [fonts](https://github.com/angrycoding/telegram-mini-app-emulator/tree/master/fonts).
