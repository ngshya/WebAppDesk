# WebAppDesk: all your web apps in one desktop window

**WebAppDesk is a desktop app for Windows, macOS and Linux that puts WhatsApp,
Slack, Teams, Gmail, Claude, ChatGPT and any other site in one window.** Work and
personal accounts stay apart, unused apps go to sleep to free memory, and whole
sections of a site can be saved for reading offline.

![Two web apps side by side in WebAppDesk, with work and personal workspaces in the bar](docs/images/split.png)

[Download](https://github.com/ngshya/WebAppDesk/releases/latest) ·
[How to install](docs/INSTALL.md) ·
[All the features](docs/FEATURES.md) ·
[Security](docs/SECURITY.md)

## What it does

### Many accounts, one window

![The Home page of WebAppDesk, with what is still to read and the favorites](docs/images/home.png)

- **Separate workspaces.** Each has its own cookies and sign-ins, so two accounts of the same service, such as work and personal, are open together.
- **29 services ready to add**, among them WhatsApp, Telegram, Slack, Microsoft Teams, Discord, Gmail, Outlook, Google Calendar, Notion, GitHub, Claude, ChatGPT, Gemini, Antigravity and Copilot. Any other site can be added with its address.
- **Split view**: two web apps side by side, with a line to drag.
- **Quick switch** with Cmd+K or Ctrl+K, favorites, and a Home page with what is still to read.

### One question, two assistants

![The same question answered by two AI assistants side by side in WebAppDesk](docs/images/ask.png)

- **Ask** sends the same question to two AI assistants side by side, such as Claude and ChatGPT, each in a new chat. You choose which two, or only one, and whether the app also presses Enter.
- The answers open in pages of their own with your sign-ins, and "Close search" puts everything back as it was. The terms of some sites do not allow a program to write for you: decide if you want it.

### Light on memory and battery

- **Web apps that sleep.** Those you do not use are hibernated, and wake up on the page where you left them.
- **They still look for news.** Sleeping chats and mail are checked from time to time, so unread messages are counted.
- **A memory limit** for all the web apps together, and the real use of memory and processor for each one.
- **Energy saver** on battery, with times that you choose.

### Read web pages offline

![A page saved for offline reading in WebAppDesk](docs/images/offline.png)

- **Save a page and the pages it links to**, down to the level you choose. They are faithful pictures of the pages, with links that work and text that can be selected.
- **Automatic updates**, also every day at the time you choose, while you are not using the app, at a gentle pace for the site.
- **A small browser of its own** to answer questions about privacy or sign in before saving, apart from your workspaces.
- **Search in all the copies**, light or dark, and a limit on the space they take.

### Notifications under your control

- Hours for each service or workspace, do not disturb, and filters by words.
- A list that says why each notification was shown or held back.
- If you want, only who writes and from which service, not the message.
- A dot on the icon in the system bar when something is unread.

### Private by design

![WebAppDesk warns that the certificate of a page comes from an authority added to the computer](docs/images/certificate.png)

- Settings, sign-ins and offline copies stay on your computer. The app has no account, no advertising and no tracking of its own.
- **Privacy mode** hides everything with one shortcut. A PIN, or the fingerprint on a Mac, locks the app.
- **Cut the network** with one click: every page closes and every connection of the app stops, until you turn it back on. The offline copies can still be read.
- Every site runs in a sandbox, and asks before it uses microphone, camera or screen. What you allow for microphone and camera can be taken back in the settings.
- One click shows who issued the HTTPS certificate of a page: this reveals a proxy that reads the traffic.

### Made to be yours

![The palettes in the settings of WebAppDesk, with the dark theme](docs/images/colors.png)

- Light, dark and black, 13 palettes or your own colors, and a bar on the left, on the right or on top.
- English, German, Spanish, French, Italian and Simplified Chinese.

## Install it

Take the file for your system from the
[last release](https://github.com/ngshya/WebAppDesk/releases/latest):

| System | File |
|---|---|
| Windows 10 and 11 | `WebAppDesk-X.Y.Z-windows-x64-setup.exe` |
| Mac with Apple chip (M1 or later) | `WebAppDesk-X.Y.Z-mac-arm64.dmg` |
| Mac with Intel processor | `WebAppDesk-X.Y.Z-mac-x64.dmg` |
| Linux Mint, Ubuntu, Debian | `webappdesk_X.Y.Z_amd64.deb` |

The app is not signed by Apple or Microsoft yet, so the first time the system
asks for one more step. **[The installation guide](docs/INSTALL.md)** has every
step, also to update and remove it.

## Work on it

```bash
git switch develop
npm ci
npm start
```

All the work happens on `develop`. Merging a pull request into `main` publishes a release:
see [docs/RELEASING.md](docs/RELEASING.md). Rules for people and agents are in
[AGENTS.md](AGENTS.md).

## Notifications do not appear

Open the bell in the bar and choose Test. If the system refuses, choose System
settings and allow WebAppDesk. With `npm start` on macOS its name is Electron.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Builds and opens the app |
| `npm run install:mac` | Builds the app and puts it in Applications |
| `npm run update` | Installs the last release from GitHub |
| `npm run package:mac` | macOS: makes the disk image and the zip |
| `npm run package:setup` | Windows: makes the installer. Needs [NSIS](https://nsis.sourceforge.io) |
| `npm run package:deb` | Linux: makes the package |
| `npm test` | Tests the rules, in a few seconds |
| `npm run test:e2e` | Tests the real app with local sites. Needs `openssl`. Do not run as root |

## Where the data is

Settings, cookies and sign-ins are in the user data folder of the system:

- macOS: `~/Library/Application Support/WebAppDesk`
- Linux: `~/.config/WebAppDesk`
- Windows: `%APPDATA%\WebAppDesk`

`config.json` holds services, workspaces and settings. `pin.json` holds the hash of the PIN, `icons` the icons of the services, `offline` the copies for offline reading, `errors.log` the unexpected errors: send it when something goes wrong. To start again
from zero, quit the app and delete the folder: you will be signed out everywhere.

## Code map

| Folder | Content |
|---|---|
| `src/core` | Rules without Electron: links, permissions, certificates, settings |
| `src/main` | Window, pages, sessions and the bridge |
| `src/renderer` | The interface |
| `test` | Tests of the rules, and `test/e2e` for the real app |
| `docs` | [Features](docs/FEATURES.md), [decisions](docs/DECISIONS.md), [security](docs/SECURITY.md), [installation](docs/INSTALL.md), [releases](docs/RELEASING.md) |
| `.github` | Checks and releases on GitHub |

## Add a language

1. Copy `src/core/lang-it.ts` to `lang-xx.ts`, with the code of the language, and translate the texts on the right. Keep the words in `{braces}` as they are.
2. Add the code and the name to `LANGUAGES` in `src/core/i18n.ts`.
3. Run `npm test`: it lists what is missing.

## Shortcuts

Ctrl instead of Cmd on Windows and Linux.

| Keys | Action |
|---|---|
| Cmd+Shift+0 | Home |
| Cmd+K | Switch to a service, or ask a question |
| Cmd+1 to 9 | Open a service by its position |
| Cmd+L | Go to the address |
| Cmd+Shift+S | Split view: another service beside this one, or close it |
| Cmd+F | Find in page |
| Cmd+R, Cmd+Shift+H | Reload, back to start |
| Cmd+Shift+P | Privacy mode |
| Cmd+Option+Shift+P | Privacy mode from any app (Ctrl+Alt+Shift+P elsewhere) |
| Cmd+Option+Shift+X | Cut the network, or turn it back on (Ctrl+Alt+Shift+X elsewhere) |
| Cmd+Shift+D | Do not disturb |
| Cmd+Shift+C | Copy the address |
| Cmd+Shift+L | Lock, when there is a PIN |
| Cmd+, | Settings |

## License

The source code is public, and free for noncommercial use: see [LICENSE.md](LICENSE.md).

- You may use, study, change and share it for noncommercial purposes.
- If you share it, changed or not, it must stay free, with its source code, under the same terms.
- **Commercial use needs an agreement first**, also inside a company: [open an issue](https://github.com/ngshya/WebAppDesk/issues).

By proposing a change you accept that it is published under these terms, and
that the owner may also include it in commercial agreements.

## Names

WebAppDesk is an independent project, not connected with the services it can open.
Their names belong to their owners.
