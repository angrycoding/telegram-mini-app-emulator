# Privacy policy

**Unofficial Telegram Mini App Emulator**, a Chrome extension. Last updated: December 28, 2026.

The extension has no analytics, no ads and no accounts. Its developer does not receive your data.

## What is stored on your device

- **Settings for each app you open:** its address, the chosen device, and the test profile, chat, phone number, location and `initData` you enter.
- **Emulated Telegram data:** cloud, device and secure storage of the app, and the permissions you gave it in the emulator.
- **Console history:** the last 200 commands.
- **A signing key** created on your device to sign test launch data.

All of this is kept in Chrome's extension storage. It is deleted when you remove the extension.

The **bot token and webhook secret** are kept only in the browser's memory and disappear when the browser closes. They are not written to disk.

## What is sent, and where

Data leaves your device only as a result of what you set up:

- **The app you open** receives the test launch data, and the emulated user, location and other values it asks for, just as it would from Telegram.
- **Telegram Bot API** (`api.telegram.org`) receives your bot token and requests if you enter a token and use bot features.
- **The proxy** you choose receives the bot token and bot requests if you turn on delivery through a proxy.
- **Your webhook** receives test updates if you turn on webhook delivery.

If a build of the extension includes a default proxy address, it is shown on the **Bot** tab. It is used only when you enter a bot token.

## Clipboard

The extension reads the clipboard only when the emulated app asks for it after your tap, and passes the text to that app. Chrome may ask you first.

## Access to websites

`localhost` is available right away. The extension works on another site only after you allow it for that site, and you can revoke this in the extension settings in Chrome. It does not collect your browsing history.

## Limited use

Data is used only to provide the emulator's features. It is not sold, not used for advertising or credit decisions, and not passed to anyone except as described above.

## Questions

Contact the developer through the extension's page in the Chrome Web Store.
