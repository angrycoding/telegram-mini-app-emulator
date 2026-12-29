# Habits

A small Telegram Mini App to start from: a habit tracker built with React, Vite and [glidestack](https://github.com/angrycoding/glidestack), with tests that run in a [Telegram emulator](https://www.npmjs.com/package/telegram-mini-app-emulator).

```bash
npm install
npx playwright install chromium
npm test
```

To see it on a phone screen, run `npm run dev`, then `npm run emulator` in a second terminal.

`npm run build` puts the finished site into `dist/`. Host it anywhere with HTTPS, send unknown paths to `index.html`, and give the address to [@BotFather](https://t.me/BotFather).
