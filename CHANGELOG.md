# Changelog

All notable changes to the npm package and the Chrome extension. Both share one version number. The Chrome Web Store may lag behind npm because of its review.

## 2.5.1 (2026-12-31)

- Fixed: if the app scrolled to a field while the on-screen keyboard was still sliding in, the whole app shifted by a few pixels, and a press at that moment was lost.
- `telegram.openKeyboard()` and `telegram.restore()` wait until the keyboard and the app have stopped moving.

## 2.5.0 (2026-12-31)

- Fixed: with the on-screen keyboard open, a press of normal length on a button of the app was lost. The keyboard closed while the button was still pressed, and the button moved away. Now the keyboard waits until the finger is lifted, as on a phone.
- Tests no longer need telegram.org every time: a copy of `telegram-web-app.js` is kept on your computer and renewed once a day.
- If the SDK did not load, the error says so and names the address, instead of "never talked to Telegram".
- `telegram.swipe()` waits until the keyboard has finished moving the app.

## 2.4.0 (2026-12-31)

- `telegram.openSettings()` opens the "⋯" menu and presses Settings, whatever the language.

## 2.3.0 (2026-12-30)

- Fixed: when `telegram.swipe()` left the app, the app never got `pointerup`. Now the finger stops at the edge and is lifted, and a warning says how far it got.
- `telegram.screenshot({ wait: false })` takes the picture at once.

## 2.2.0 (2026-12-30)

- `telegram.minimize({ sleep: "silent" })`: the app sleeps, but the server is not told that the connection is gone, as often happens with a real phone. The panel has the same choice.

## 2.1.0 (2026-12-30)

- `telegram.anotherUser()` opens a second phone in the same test, with its own user and storage.
- `telegram.minimize()` and `restore()`. With `sleep: true` the app is suspended as on a phone: timers stop, requests and WebSockets are cut. The panel has the same setting.
- Bad network: no internet or a slow one, in the panel and as `telegram.setOffline()` and `setNetwork()`.
- `telegram.swipe()`: a slow drag or a quick flick.
- `telegram.screenshot()` waits until the app has loaded and stopped moving.
- `haptics: false` in `telegram.open()` hides the vibration label. The `--screenshot` command always hides it.
- `--device`, `--language` and `--theme` accept lists, and `--screenshot` then saves all the pictures into a folder.

## 2.0.12 (2026-12-30)

- New `--bot-name` option of the command: the name in the header, for example for screenshots.
- Fixed: `--screenshot` could catch the loading screen of a slow app. Now it waits until the app is shown, up to 20 seconds.
- Fixed: `--language` and the `language` option of `telegram.open()` changed only the phone's language, and `language_code` of the user stayed `en`. Now both change, as in the panel. To keep them different in a test, pass `user: { language_code }`.

## 2.0.11 (2026-12-30)

- The on-screen keyboard has an emoji panel, including flags, families and skin tones that take several characters each.

## 2.0.10 (2026-12-30)

- The system language list now has all 79 languages Telegram is translated into, up from 18. Languages with several regions get a region choice, for example `en-GB`.
- This changelog is included in the npm package.

## 2.0.9 (2026-12-30)

- The browser tab shows the name from the app's header, so several open apps are easy to tell apart.
- Fixed a thin light line above the header on Android when the phone is scaled down to fit the window.

## 2.0.8 (2026-12-30)

- Phone fonts. Android uses Roboto, also for pages that set no font. iPhone uses San Francisco on a Mac and the similar Inter elsewhere. Fonts your app loads itself are not touched.
- Text width may change in your screenshots, so visual tests may need new reference images.

## 2.0.7 (2026-12-30)

Not published on npm: these changes are part of 2.0.8.

- On iPhone the header shows the "mini app" caption under the name, and both are centered, as in Telegram for iOS.

## 2.0.6 (2026-12-30)

- The status bar is colored as in Telegram: the header color on Android, black on iPhone when the app is expanded.
- The chat behind the app is dimmed, and an expanded app on Android has no rounded corners.

## 2.0.5 (2026-12-30)

- New `botName` option for `telegram.open()` sets the name in the header.

## 2.0.4 (2026-12-30)

- With a bot token set, the header shows the bot's name in the user's language.
- Header buttons are drawn as icons and look closer to the real ones.

## 2.0.3 (2026-12-30)

- Fixed `setLandscape()` in the Playwright helper: it now respects `lockOrientation()`, like a real phone.

## 2.0.2 (2026-12-29)

- Scrollbars look like on a phone: they lie over the page, take no width and show only while scrolling.

## 2.0.1 (2026-12-29)

- Fixed Telegram buttons missing a press while the on-screen keyboard is open.

## 2.0.0 (2026-12-29)

- First public release: the Chrome extension, the `npx telegram-mini-app-emulator` command and the Playwright helper.
