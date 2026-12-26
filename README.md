# WebAppDesk

One desktop window for your web apps, grouped in isolated workspaces.
Version 0.3.0 has all the planned desktop features. It is not packaged or signed yet.

## Run it

You need Node.js 22 or later (`node --version`).

```bash
npm install
npm start
```

The first start downloads Electron (over 100 MB) and can take a few minutes.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Builds and opens the app |
| `npm test` | Tests the rules, in a few seconds |
| `npm run test:e2e` | Tests the real app with local sites. Needs `openssl`. Do not run as root |

## Where the data is

Settings, cookies and sign-ins are in the user data folder of the system:

- macOS: `~/Library/Application Support/webappdesk`
- Linux: `~/.config/webappdesk`
- Windows: `%APPDATA%\webappdesk`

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
| Cmd+K | Switch to a service |
| Cmd+1 to 9 | Open a service by its position |
| Cmd+F | Find in page |
| Cmd+R, Cmd+Shift+H | Reload, back to start |
| Cmd+Shift+P | Privacy mode |
| Cmd+Option+Shift+P | Privacy mode from any app (Ctrl+Alt+Shift+P elsewhere) |
| Cmd+Shift+L | Lock, when there is a PIN |
| Cmd+, | Settings |
