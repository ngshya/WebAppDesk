# Decisions: Notifications

What is shown, held back and counted. How to write one: [DECISIONS.md](../DECISIONS.md).

| # | Date | Decision | Reason |
|---|---|---|---|
| 18 | 2026-12-26 | Notifications of the pages are replaced by the app's own | The only way to filter them before they appear. Those of background workers, which cannot be read, are shown only when no rule is active |
| 19 | 2026-12-26 | Order: Privacy mode, service, filter, hours. A service without rules is not filtered | Better one notification too many than an important one lost |
| 26 | 2026-12-26 | The filter uses words and `*`, not regular expressions | A regular expression can be made endless by a hostile message |
| 48 | 2026-12-26 | Unread counts come first from the number that a site gives for its icon, then from the title | Telegram gives it only in the first way. Read in the code of both its versions |
| 49 | 2026-12-26 | Notifications of background workers pass through the app too. Replaces the second part of 18 | Now they can be filtered, held back and listed like the others |
| 50 | 2026-12-26 | Do not disturb replaces "Mute all" in the bar | One button for notifications and sound. It comes before every rule and never touches a call. Sound alone is still in the settings |
| 65 | 2026-12-26 | The answer of the system to each notification is read and shown | macOS refuses those of apps that are not signed or not allowed, and says so only with an event. The list called them "shown" |
| 74 | 2026-12-26 | "Unread" is a part of the panel of the bell | One place for what has arrived, and no other button |
| 153 | 2026-12-28 | The icon in the system bar has a dot, not a number, when something is unread. Nothing in Privacy mode or when locked | Asked by the owner. A number cannot be read at 18 pixels: it is under the pointer. On macOS the dot has the color of the bar, because a colored icon would not follow it. `tray-unread.svg` is its source |
| 177 | 2026-12-31 | The app answers `getNotifications` too, from a list kept in the page or in the worker that showed them | In Electron it never answers. The worker of Telegram Web A waits for it before each notification, so none arrived: read in its public code. A page and its worker do not see each other's, and the list starts again with them |
| 178 | 2026-12-31 | A page and its worker always hear that notifications are allowed. Only the app holds them back | The browser said "denied" with do not disturb, Privacy mode, the filter, the hours or the sound off. A site can turn its own off for that, and they stay off. Frames keep the answer of the browser: theirs do not pass through the app |
| 179 | 2026-12-31 | In a worker, `focus()` of a page answers yes without doing anything | The browser refuses it, because the click was not on one of its own. Many sites say which chat to open only after it, and the app has already opened the service |
| 180 | 2026-12-31 | A setting for all the services shows the title and the service, not the text. The list of the bell keeps the text, and the filter reads it. Off by default | Asked by the owner: to know who writes without others reading what. The app cannot tell a name from a message, so the title is shown as the site gives it. Notifications of frames, which the app cannot change, are refused while it is on |
