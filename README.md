# WebAppDesk

One desktop window for your web apps, grouped in isolated workspaces.
It is not signed by Apple or Microsoft yet.

## Install it

Services, settings and sign-ins stay when you update.

With Node.js 22, git and the [GitHub command line](https://cli.github.com),
on macOS and on Linux Mint, Ubuntu or Debian:

```bash
gh auth login                  # only the first time
gh repo clone OWNER/webappdesk
cd webappdesk
npm run update
```

Use `npm run update` again for each new version. There is no installer for
Windows yet, and the Mac version is for Apple chips. On other Macs, build it:
`npm ci && npm run install:mac`.

## Work on it

```bash
git switch develop
npm ci
npm start
```

All the work happens on `develop`. Merging it into `main` publishes a release:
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
| `docs` | [Features](docs/FEATURES.md), [decisions](docs/DECISIONS.md), [security](docs/SECURITY.md), [releases](docs/RELEASING.md) |
| `.github` | Checks and releases on GitHub |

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
