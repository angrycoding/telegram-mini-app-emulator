# Chrome Web Store: что вставлять в форму

Страница расширения: https://chromewebstore.google.com/detail/glkioibfjjgphedhchhldbddooffpgof

Название и короткое описание магазин берёт из архива (`_locales`).

## Store listing

- **Category:** Developer Tools
- **Language:** English, затем добавить Russian
- **Store icon:** `images/icon-128.png`
- **Screenshots:** `store/images/en/*.png`, для русского языка `store/images/ru/*.png`
- **Small promo tile:** `store/images/promo-440x280.png`

Марки и модели телефонов в описании не перечислять: 2026-12-30 магазин отклонил 2.0.10 за такую строку (Keyword Spam, Yellow Argon).

### Description, English

```
Run and debug Telegram Mini Apps right in Chrome. No phone, no tunnel, no bot required.

Open your app, for example http://localhost:3000, and click the extension icon. The page reopens as if Telegram had launched it. Your app keeps its own real SDK: only the Telegram client around it is emulated.

WHAT YOU GET
• Main, secondary, back and settings buttons, popups, QR scanner, invoices, fullscreen, safe areas
• Cloud, device and secure storage, biometrics, location and motion sensors
• Valid initData signed with your bot token, for every way an app can be launched
• Awkward cases on demand: denied permissions, failed payments, old versions, expired or broken initData
• A console inside the app with logs, protocol events, completion and short docs
• Popular phones with their frames, plus the desktop and web clients
• Rotation, themes, phone fonts, a working on-screen keyboard and all 79 languages of Telegram
• Optional connection to your real bot

PRIVACY
No analytics and no accounts. localhost works right away; other sites only after you allow them. Bot tokens stay in memory until the browser closes and are not written to disk.

The engine is always Chromium, so do a final check on a phone.

Not affiliated with or endorsed by Telegram.
```

### Description, Russian

```
Запуск и отладка Telegram Mini Apps прямо в Chrome. Без телефона, туннеля и бота.

Откройте своё приложение, например http://localhost:3000, и нажмите на иконку расширения. Страница откроется так, будто её запустил Telegram. Приложение работает со своим настоящим SDK, эмулируется только клиент Telegram вокруг него.

ЧТО УМЕЕТ
• Главная и вторая кнопки, «Назад», настройки, окна, сканер QR, счета, полный экран, безопасные зоны
• Облачное, локальное и защищённое хранилища, биометрия, геопозиция, датчики движения
• Верный initData с подписью токеном вашего бота для каждого способа запуска
• Неудобные случаи: отказ в доступе, неудачная оплата, старая версия, просроченный или испорченный initData
• Консоль внутри приложения: логи, события протокола, подсказки и краткая справка
• Популярные телефоны с корпусами, а также настольный и веб-клиент
• Поворот, темы, шрифты телефона, рабочая экранная клавиатура и все 79 языков Telegram
• Связь с вашим настоящим ботом, по желанию

КОНФИДЕНЦИАЛЬНОСТЬ
Без аналитики и аккаунтов. localhost работает сразу, другие сайты только с вашего разрешения. Токен бота хранится в памяти до закрытия браузера и на диск не пишется.

Внутри всегда Chromium, поэтому окончательно проверяйте приложение на телефоне.

Проект не связан с Telegram и не одобрен им.
```

## Privacy

**Single purpose**

```
Lets developers run and debug their own Telegram Mini Apps in Chrome by emulating the Telegram client around the app.
```

**storage**

```
Saves the developer's emulator settings, emulated app storage and console history on the device. Bot tokens are kept in session storage only.
```

**activeTab**

```
Reads the address of the current tab when the user clicks the extension icon, to open that page in the emulator.
```

**scripting**

```
Registers two packaged scripts. bridge.js must run before the app's own scripts, to provide the interface the Telegram client normally gives a Mini App. frame.js tells the emulator which frame holds the app, so that it can insert one style there: the phone's default font. Both do nothing unless the page is inside the emulator's own frame.
```

**declarativeNetRequestWithHostAccess**

```
In the emulator tab only, sets the User-Agent and Accept-Language of the emulated device and removes X-Frame-Options / frame-ancestors, because native Telegram clients do not open Mini Apps in a frame. Rules are session-only and removed when the tab leaves the emulator.
```

**Host permissions**

```
localhost and 127.0.0.1: the developer's local app, which the emulator opens and connects to. api.telegram.org: Bot API calls the developer makes with their own bot token. All other sites are optional and requested one at a time, when the developer opens an app hosted there.
```

**Remote code:** No.

```
All extension code is in the package. The emulator has a developer console: the user types JavaScript, and it runs in the page of their own app, like the Chrome DevTools console. Nothing is fetched and executed by the extension.
```

**Data usage**, отметить:

- Personally identifiable information (тестовый профиль и телефон)
- Authentication information (токен бота)
- Location (координаты, введённые вручную)
- Website content (логи и ошибки открытого приложения)

Затем поставить все три подтверждения: данные не продаются, не используются не по назначению и не нужны для оценки кредитоспособности.

**Privacy policy URL:** https://tg-miniapp-emulator.pages.dev/privacy

Страница собирается из `PRIVACY.md`: `node store/site.mjs`. В политике для вопросов указана страница расширения в магазине, поэтому в аккаунте разработчика нужен подтверждённый контактный email.

## Test instructions

```
1. Open any web page that you serve on localhost and that includes https://telegram.org/js/telegram-web-app.js.
2. Click the extension icon. The page opens inside the emulator.
3. On the Console tab, run: Telegram.WebApp.showAlert("Hello")
No account or bot token is needed.
```
