# Decisions: Project

Tools, tests, packages, releases, license. How to write one: [DECISIONS.md](../DECISIONS.md).

| # | Date | Decision | Reason |
|---|---|---|---|
| 1 | 2026-12-25 | Electron and TypeScript | One browser engine on macOS, Linux and Windows. Tauri uses a different engine on each system |
| 2 | 2026-12-25 | Desktop first, mobile later | Rules live in `src/core`, without Electron, so they can be reused |
| 13 | 2026-12-26 | App tests run as a normal user, never as root | The sandbox does not start as root, and must not be turned off for tests |
| 37 | 2026-12-26 | The name stays WebAppDesk | The singular is the usual form in compound names |
| 38 | 2026-12-26 | Unexpected errors go to `errors.log`, and tests fail if there is one | Electron's own dialog stops the whole app |
| 39 | 2026-12-26 | On macOS the app is built on the user's own Mac | Without a paid Apple account, a downloaded app is blocked by macOS. One made on the same Mac is not |
| 40 | 2026-12-26 | Packages are made only with tools of the system and of the Electron project | Nothing unknown takes part in what signs or builds the app |
| 66 | 2026-12-26 | `npm start` signs Electron locally on macOS | Electron comes with a signature that macOS does not accept for notifications |
| 81 | 2026-12-26 | Electron stays | Asked by the user. Tauri and native apps use WebKit on macOS: the frame is lighter, but the sites are most of the memory, and those for calls are made for Chromium first. To be measured with a prototype only if memory is still a problem |
| 87 | 2026-12-26 | Work on `develop`; a merge into `main` publishes the version in package.json | Asked by the user. The version and its notes are checked before the merge, and the tag is made last: a failed release leaves nothing behind |
| 88 | 2026-12-26 | The release publishes the same files that its checks have built | What was tried is what is installed |
| 89 | 2026-12-26 | `npm run update` downloads with `gh` | It works with a private repository, and a file that does not come from a browser is not blocked by macOS |
| 90 | 2026-12-26 | Windows installer made with NSIS, for one user and without administrator. Limits decision 40 | Windows has no tool of its own to make one. NSIS is open and well known, and many company computers give no administrator rights |
| 91 | 2026-12-26 | Each release has files to double-click for macOS too, for Apple and Intel. Replaces 42 | Asked by the user. macOS stops the app the first time, but the user can allow it: the steps are in INSTALL.md |
| 92 | 2026-12-26 | `--quit` closes the open app | The Windows installer must replace files in use. Closing the window only hides the app, and ending it by force could lose data |
| 93 | 2026-12-26 | Every package is opened before it is published | The app tests use the code before it is packed: a package that does not start would go unnoticed |
| 94 | 2026-12-26 | On Windows the app completes its own shortcut in the Start menu | Without its identity there, Windows shows no notifications |
| 97 | 2026-12-26 | Code, comments, documents and commits stay in English | Asked by the user |
| 100 | 2026-12-26 | On a Mac, who cannot write in the Applications folder of everyone gets the app in the one of the home | Asked by the user: the installation stopped at the last step. The guide says to ask who manages a company Mac first |
| 127 | 2026-12-27 | The license is PolyForm Noncommercial 1.0.0, unchanged, with a condition of our own: what is shared stays free, with its source code, under the same terms. Commercial use only by agreement | Asked by the owner. No known license says both things for software: AGPL allows commercial use, PolyForm does not ask for the source code. So the project is "source available", and is not called open source |
| 128 | 2026-12-27 | The app tests are in three parts, each on a computer of its own and from a new app | Asked by the owner: six minutes one after the other, about two together. Balanced by their time, and near tests that need each other stay in the same part |
| 129 | 2026-12-27 | A release publishes the files that the pull request has already checked, when what is in `main` is the same to the last byte. Otherwise it builds them again | Asked by the owner: the same checks were done twice. The name of the files holds the content they are made from, and only a branch of this repository counts: a stranger could send files with any name from a copy |
| 136 | 2026-12-27 | The checks that protect `main` have their name only where they really run | A push to `develop` skips macOS and Windows, on the same commit as the pull request. GitHub counts a skipped check as passed, so the merge was allowed while macOS was still waiting |
| 145 | 2026-12-27 | Only the package for macOS is needed to merge: rules, package, installation and start. The tests of the app on macOS are one job in a workflow of its own, for information | Asked by the owner: four Macs were needed for each pull request, GitHub often has none free for 15 minutes and then cancels the job. A failure of those tests did not stop the merge before either. They are apart because the release takes the files only from checks that have all passed |
| 147 | 2026-12-28 | Decisions are in one file for each subject, and those no longer valid are apart | All together they had to be read before each change, mostly for nothing |
| 148 | 2026-12-28 | `oxlint` looks for common mistakes, also those that need the types. Only for development. What it does not know is in `scripts/code.test.mjs` | A promise forgotten or a sum lost while waiting passes the compiler. ESLint does not work yet with the TypeScript that is used here |
| 149 | 2026-12-28 | The app tests are in one file for each subject, and each test starts from a new app. Changes 128: the three parts are now groups of files | A test that failed took the following ones with it, and none could be tried alone |
| 150 | 2026-12-28 | The app tests also run on Windows, for information, after each change of `develop` | Only rules, installer and start were tried there |
| 151 | 2026-12-28 | `desk.ts` and the interface are in parts, one for each subject. A part of the desk is given functions, not the desk itself; `npm run lint` refuses files that import each other in a circle | One file of 1,700 lines had to be read for any change. The settings and the open pages keep one owner |
| 159 | 2026-12-28 | When the package for macOS never had a machine, a job on Linux runs it again, up to three times. It has the only permission to start checks again, works only for branches of this repository, and stops at any other failure | Asked by the owner: about half of these jobs found no Mac in a day, and each time somebody had to press the button. It waits beside the checks because a run cannot repeat itself while it goes on |
| 162 | 2026-12-28 | The app tests ring the timers of the app instead of waiting for them, with `test/e2e/clock.cts` loaded before it. The tests of the rules are in the file with the name of their module, and a test checks it | A third of the time went in waiting for a timer of 30 or 60 seconds. The app has no code for the tests, and what a timer does stays the real one: broken on purpose in eight places, the faster tests noticed each of them. The files had the names of old versions, so nobody knew where to look |
