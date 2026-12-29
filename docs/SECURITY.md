# Security

The sites are treated as untrusted: one of them could be attacked or show hostile adverts.

| Problem | Protection |
|---|---|
| A page tries to reach the computer | Sandbox always on, no Node, and only a one-way channel for notifications in the pages of services |
| A page sends false notifications | Text only, cut to a length, at most 20 in 10 seconds; accepted only from the main page or the background worker of a service |
| A page pretends to be the interface | Each message is accepted only from the exact page of the interface |
| Hostile text in names or titles | Always written as text, and the interface runs only its own files |
| The interface reads other files | Private address with two allowed folders, no `file://` |
| Links that open files or programs | Only http, https, mail and phone leave the app; at most 10 in 10 seconds |
| Fake sign-in windows | Their title always starts with the real site |
| Permissions | All denied except notifications, copy and full screen; microphone and camera are asked, and the screen each time, before anything can record it. A yes to microphone or camera is kept for that exact site, in that workspace, until the user takes it back in the settings; it is never read from a backup |
| Dangerous downloads | Clean names, no overwriting, programs never opened from the app, at most 20 in a minute |
| Guessing the PIN | Slow hash; after 5 mistakes a wait that doubles up to 1 hour, also after a restart |
| Locked app | The interface receives no names, addresses or notifications, and every other action is refused |
| Malformed icons | Opened only in the sandbox of the page they come from, and read up to 500 KB |
| Proxy | A wrong address is refused, never ignored; pages wait until the proxy is set |
| Wrong certificates | Refused, with no way to continue |
| Passkeys | Refused, never read or stored |
| Personal certificates | Never sent to a site |
| Damaged or modified settings | Checked field by field; the damaged file is kept aside |
| Crash while saving | Written to a temporary file first |
| Pages opened by themselves for offline reading | Same sandbox, in a window never shown; no permissions, downloads, new windows, sound or questions. Links that sign out or change something are not followed. Sites that are not services get a session of their own, that of the small browser |
| The user wants no connection at all | "Cut the network" closes every page, stops the workers of the sites and refuses new connections in every session. It acts only on this app, and what was already sent is sent |
| The app writes a question in a page | Only after a click or Enter of the user, once, in the services chosen, on their own addresses and in an empty box; the answers are never read. Its pages follow the same rules as those of the services |
| Any site opened in the small browser | Same sandbox, only http and https, a session apart from every workspace; no permissions, downloads, passwords of the network or new windows. One button deletes all that it keeps |
| Hostile content in an offline copy | Only pictures and plain text are kept, no code; the pictures are served only by exact name, and never while the app is locked |
| Two copies of the app | The second one only shows the first |

## What it does not protect from

- Anyone who can use your computer account can open the app and its sign-ins. The PIN closes the app but does not encrypt the data: who can read the disk can read the sign-ins, or delete the PIN file.
- Cookies are not encrypted yet: it needs a signed package. Until then, treat the data folder as secret and keep the disk encrypted.
- A site allowed to use the microphone or the camera can turn them on again without a question, as in a browser. Allow only those that you trust.
- Offline copies are pictures of pages, also private ones, and are not encrypted. The PIN hides them in the app, not on the disk.
- The certificate button uses a connection of its own, on the same network. It shows the common kinds of interception, not a program reading the screen or the memory.
- Security fixes of Chromium arrive with Electron: update it often (`npm outdated`).

## Releases

- Only the last job of a release can write in the repository. All the others can only read.
- Actions of GitHub are pinned to a commit, and libraries to the lock file. Dependabot proposes the updates.
- The Windows installer writes only in the folders and settings of the present user.
- `npm run update` compares each file with `SHA256SUMS`. This finds a broken download, not a stolen GitHub account: for that, signed packages are needed.

## Before giving the app to others

Signed packages, automatic updates, cookie encryption (the other Electron fuses are already set), and a check of the terms of each service.
