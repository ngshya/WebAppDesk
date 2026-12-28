# Decisions

Why the app is as it is. They are in one file for each subject: open only the one you need.

| File | Subject |
|---|---|
| [pages](decisions/pages.md) | Pages, sign-ins and network. Links, sessions, identity of the browser, certificates, proxy, sites in the list |
| [sleep](decisions/sleep.md) | Sleep, memory and battery. When a service sleeps, wakes up and is checked, and what it costs |
| [notifications](decisions/notifications.md) | Notifications. What is shown, held back and counted |
| [interface](decisions/interface.md) | Interface. Window, bar, Home, split view, colors, languages, icons |
| [offline](decisions/offline.md) | Offline reading. Copies, downloads, reader and small browser |
| [project](decisions/project.md) | Project. Tools, tests, packages, releases, license |
| [replaced](decisions/replaced.md) | No longer valid. Replaced as a whole by a later decision. Only to know how it went |

To find one by its number: `grep -rn "^| 98 |" docs/decisions`.

To add one:

- it goes at the end of the file of its subject, with the next free number of all the files: `npm test` says when one is missing or used twice;
- an old one is never rewritten: the new one says which one it changes or replaces. When nothing of the old one is valid any more, its row moves, as it is, to [replaced](decisions/replaced.md).
