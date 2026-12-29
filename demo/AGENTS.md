# For coding agents

This is a Telegram Mini App: React, Vite and [glidestack](https://github.com/angrycoding/glidestack) for pages and the Back button.

- **After every change run `npm test`.** It checks types and then the app itself in a Telegram emulator. No phone, bot or tunnel is needed.
- If the browser is missing, run `npx playwright install chromium`.
- To see the app, run `npm run dev` in the background, then `npx telegram-mini-app-emulator --target http://localhost:5173 --screenshot app.png`.
- Add a test in `tests/` for each new screen. Copy the style of `tests/app.spec.ts`.

## Where things are

- `src/main.tsx`: routes and Telegram setup.
- `src/pages.tsx`: screens.
- `src/telegram.ts`: every call to `Telegram.WebApp`. Add new ones here.
- `src/habits.ts`: data, kept in Telegram's cloud storage.

## Rules

- Do not replace or mock `window.Telegram`. The emulator works with the real SDK.
- Telegram draws the main and Back buttons, outside the page. In tests use `telegram.mainButton` and `telegram.pressBack()`, not `app.getByRole(...)`.
- Use the theme colors in `src/style.css`, so that the app follows light and dark Telegram themes.
- Check `isVersionAtLeast` before calling methods newer than Mini Apps 6.0.
