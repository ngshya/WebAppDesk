# WebAppDesk

One desktop window for your web apps, grouped in isolated workspaces.
It runs on Windows, macOS and Linux, in English, German, Spanish, French,
Italian and Simplified Chinese.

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
| Cmd+K | Switch to a service |
| Cmd+1 to 9 | Open a service by its position |
| Cmd+L | Show the address bar |
| Cmd+Shift+S | Split view: another service beside this one, or close it |
| Cmd+F | Find in page |
| Cmd+R, Cmd+Shift+H | Reload, back to start |
| Cmd+Shift+P | Privacy mode |
| Cmd+Option+Shift+P | Privacy mode from any app (Ctrl+Alt+Shift+P elsewhere) |
| Cmd+Shift+D | Do not disturb |
| Cmd+Shift+C | Copy the address |
| Cmd+Shift+L | Lock, when there is a PIN |
| Cmd+, | Settings |
