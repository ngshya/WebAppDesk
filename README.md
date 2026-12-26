# WebAppDesk

One desktop window for your web apps, grouped in isolated workspaces.
Version 0.8.2 has all the planned desktop features. It is not signed by Apple or Microsoft yet.

## Install it

Quit any copy that is already open first. Services, settings and sign-ins stay when you update.

**macOS.** With Node.js 22 or later, in the Terminal, inside this folder:

```bash
npm install
npm start
```

macOS does not block it, because nothing is opened with a double click. To have
the app in Applications with its icon, use `npm run install:mac` in place of
`npm start`: from then on it opens like any other app.

**Linux Mint, Ubuntu, Debian.** Double-click the `.deb` file.

**Windows.** There is no installer yet.

## Work on it

```bash
npm install
npm start
```

## Notifications do not appear

Open the bell in the bar and choose Test. If the system refuses, choose System
settings and allow WebAppDesk. With `npm start` on macOS its name is Electron.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Builds and opens the app |
| `npm run install:mac` | Builds the app and puts it in Applications |
| `npm run package:dmg` | macOS: makes a disk image |
| `npm run package:deb` | Linux: makes the package |
| `npm test` | Tests the rules, in a few seconds |
| `npm run test:e2e` | Tests the real app with local sites. Needs `openssl`. Do not run as root |

## Where the data is

Settings, cookies and sign-ins are in the user data folder of the system:

- macOS: `~/Library/Application Support/WebAppDesk`
- Linux: `~/.config/WebAppDesk`
- Windows: `%APPDATA%\WebAppDesk`

`config.json` holds services, workspaces and settings. `pin.json` holds the hash of the PIN, `icons` the icons of the services, `errors.log` the unexpected errors: send it when something goes wrong. To start again
from zero, quit the app and delete the folder: you will be signed out everywhere.

## Code map

| Folder | Content |
|---|---|
| `src/core` | Rules without Electron: links, permissions, certificates, settings |
| `src/main` | Window, pages, sessions and the bridge |
| `src/renderer` | The interface |
| `test` | Tests of the rules, and `test/e2e` for the real app |
| `docs` | [Features](docs/FEATURES.md), [decisions](docs/DECISIONS.md), [security](docs/SECURITY.md) |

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
