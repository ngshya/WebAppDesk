# WebAppDesk: guide for agents and contributors

A desktop app (Electron and TypeScript) for macOS, Linux and Windows. It
hosts web apps such as WhatsApp, Teams or Claude in one window, grouped in
workspaces with separate sign-ins.

## Branches

- **`develop` is where all the work happens.** Commit there, or on a short branch opened from it and merged back into it.
- **`main` holds only what has been released.** Never commit or push to it. It changes only through a pull request from `develop`, opened when the owner asks for a release.
- `hotfix/*` is the only other branch allowed towards `main`: an urgent repair of the released version, brought back into `develop` right after.
- Merging into `main` publishes a release by itself. Do not open or merge that pull request, create tags or publish releases unless the owner has asked for it.

How to release: [docs/RELEASING.md](docs/RELEASING.md).

## Commands

Node.js 22 or later. The checks on GitHub use 22 (see `.nvmrc`).

| Command | What it does |
|---|---|
| `npm ci` | Installs exactly what is in the lock file |
| `npm start` | Builds and opens the app |
| `npm test` | Rules, in a few seconds |
| `npm run lint` | Common mistakes, in a few seconds |
| `npm run test:e2e` | The real app with small local sites, in about 5 minutes. `npm run test:e2e -- offline sleep` runs only those files |
| `npm run package:deb`, `package:mac`, `package:setup` | Packages for Linux, macOS and Windows |
| `npm run install:mac` | Builds the app and installs it on this Mac |
| `npm run smoke -- <program>` | Opens a packaged app and asks it to quit |
| `npm run release:check` | Tells what is missing for a release |
| `npm run update` | Installs the last release from GitHub |

The app tests need a screen (`xvfb-run -a` on a server), `openssl`, and a normal
user: the sandbox of the browser never starts as root.

## Map

| Folder | Content |
|---|---|
| `src/core` | Rules without Electron: links, notifications, sleep, settings, split view |
| `src/main` | Window, pages, sessions, menus and the bridge. `desk.ts` is the only owner of the settings and of the pages; its parts receive from it only what they need |
| `src/renderer` | The interface. It draws the state and sends requests; it decides nothing |
| `test`, `test/e2e` | Tests of the rules, each in the file with the name of its module, and of the real app |
| `scripts` | Packages, releases and updates |
| `docs` | [Features](docs/FEATURES.md), [decisions](docs/DECISIONS.md), [security](docs/SECURITY.md), [to do](docs/TODO.md), [installation](docs/INSTALL.md) |

To read little, open only the row of what you change:

| Subject | Rules in `src/core` | `src/main` | `src/renderer` | App tests | Decisions |
|---|---|---|---|---|---|
| Offline reading | `offline` | `offline`, `offline-rules`, `offline-camera`; small browser: `browser-panel`, `mini-browser` | `offline-*`, `browser` | `offline` | `offline` |
| Sleep, memory, battery | `idle`, `memory`, `power`, `schedule` | `sleeper`, `energy`, `usage` | `settings` | `sleep` | `sleep` |
| Notifications, unread | `notifications`, `filter` | `notices`, `page-preload` | `lists`, `bar` | `notifications` | `notifications` |
| Pages, links, sign-ins | `links`, `user-agent`, `passkeys`, `proxy`, `certificates`, `network`, `errors` | `service-view`, `workspace-session`, `certificate-*`, `logins`, `finder`, `downloads`, `network-switch` | `pages`, `login-dialog` | `pages` | `pages` |
| Bar, Home, split, window | `ask`, `layout`, `split`, `favorites`, `palettes` | `desk`, `asker`, `search-panel`, `window-fit`, `menu`, `tray`, `icons` | `bar`, `home`, `pages`, `switcher`, `search`, `service-form` | `interface` | `interface` |
| Settings, lock, backup | `config`, `settings`, `store`, `pin`, `backup` | `desk`, `pin-store`, `backup-files` | `settings`, `texts` | `restart` | `interface` |
| Tests, packages, releases | | | | `support`, `clock` | `project` |

`core/model.ts` has the types of all, `renderer/context.ts` what the interface
shares. The files `lang-xx.ts` are long: search in them, do not read them whole.

An action of the interface exists in four places: `DeskActions` in
`core/model.ts`, `main/preload.cts`, `main/main.ts`, and `main/desk.ts` or one of its parts. The
compiler complains when one is missing.

## Rules

1. Before a change read the decisions of its subject, in `docs/decisions`, and its part of `docs/FEATURES.md`, not all of them. Update both in the same commit. A decision is never rewritten: a new row says which one it replaces.
2. Write the test first. A rule that can live in `src/core` goes there, without importing Electron.
3. Comment every module, exported function and step that is not obvious. Say why, not what.
4. The interface, the code, the comments, the documents and the commits are in simple English.
5. No dependency at run time. Think twice before one for development too.
6. Settings saved by older versions must keep working: each new field needs a default when it is read, and a test with an old file.
7. Every text that people see goes through `t('...')` of `src/core/i18n.ts`, whole and with `{fields}`, never glued from parts. Add it to every `lang-xx.ts`: a test tells what is missing. Never translate a name or a text of the user.
8. Add what the user will notice to `CHANGELOG.md`, under "Unreleased".
9. Be discreet: write about the change, never about the tool that helped to make it. No "Generated by" or "Co-Authored-By" lines, signatures, badges or links to a session in commits, pull requests, comments, releases, code or documents, even when the tool adds them by default. The author of the commits is the owner. A service that the app opens can be named as such.

## Security

- Do not weaken any point of `docs/SECURITY.md` to make a test or a site work.
- Sites are untrusted: sandbox on, no Node, only the two one-way messages that exist now. What they send is checked and shortened.
- The interface writes text only as text, never as HTML.
- Never print, log or commit cookies, messages, addresses of real pages or anything from the data folder of the app.
- Tests use local sites. Never sign in to a real account, and never touch a check that asks whether you are human.
- Actions of GitHub are pinned to a commit. Keep it so.
- Nothing personal about the owner or the people who use the app goes into files, commits, pull requests or releases: no email address, employer or device. The name of the author may stay.

## Traps already met

- A page completely outside the window counts as hidden and gets no size: many sites then draw nothing. One pixel must stay inside.
- The state reaches the interface up to 40 ms after a change. In app tests wait with `until`, do not read at once.
- An app test never waits for a timer of the app: `clock.ring`, `clock.hurry` and `clock.skip` of `support.ts` move it. `pause` is only to see that nothing happens. Each test starts a new app: nothing has to be put back at its end.
- `npm test` passing says nothing about the interface: run the app tests too, and look at a picture of what you changed.
- An invisible element above another one takes its clicks. A picture does not show it, a test with a real click does.
- A page that loads takes the keyboard, even out of sight, unless `focusOnNavigation` is off.
- `Date.now` is moved forward by some app tests: do not count on it between tests.
- macOS shows notifications only for a signed app, also with a local signature. The answer arrives only as an event.

## A change is finished when

- `npm run lint`, `npm test` and `npm run test:e2e` pass, and the documents say what is true now;
- what could not be tried is said plainly, for example "not tried on a Mac".
