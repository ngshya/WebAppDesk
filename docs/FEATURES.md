# Features

"Tested" means covered by automatic tests on Linux.
macOS and Windows are to be checked by hand.

| Area | Feature | Status |
|---|---|---|
| Services | 29 ready-made services, plus any other site | Tested; all the new ones opened by hand, without signing in |
| Services | Chosen from a list, several at once and for more than one workspace; other sites with an "Advanced" part | Tested |
| Services | The same site several times in a workspace, with one sign-in | Tested |
| Services | Split view: two side by side, on the side chosen from the menu, with a line to drag | Tested |
| Services | "Always awake" also after a restart and with low battery | Tested with a simulated battery |
| Services | After a restart, those used before open once by themselves, one at a time, then sleep; above the memory limit they are only checked | Tested |
| Services | New try by itself without network, four times, or after a crash; then by hand, or when the network is back | Tested; wake-up of the computer to be checked by hand |
| Workspaces | Hours: outside them, silent and asleep | Tested |
| Notifications | "Unread" list in the panel of the bell | Tested |
| Look | The address is always shown, unless the settings hide it; Ctrl or Cmd+L goes to it | Tested |
| Installation | Releases on GitHub, installed with `npm run update` | Tested with a simulated release on Linux; to be tried on GitHub and on macOS |
| Installation | Installers for Windows, macOS (Apple and Intel) and Linux Mint, Ubuntu, Debian in each release | Installed, opened and removed by the checks on GitHub; the warnings of macOS and Windows, only by hand |
| Installation | Start at login | Written and removed on Linux by hand; to be checked on macOS |
| Home | A field that opens a service or takes a question, with its list under it; what to read, favorites (one service or a pair side by side), memory and hours; shown at start, if wanted | Tested |
| Services | Edit name, initials, address and patterns; remove | Tested |
| Services | Reorder inside a workspace by dragging | Rule tested, dragging not |
| Services | Return to the start page after a time without use | Rule tested |
| Workspaces | Any number, free names and colors, separate sign-ins, rename, delete with their data | Tested |
| Services | Icon of the site, initials, or an image of the user | Tested |
| Workspaces | Reorder by dragging or from the menu | Tested |
| Workspaces | Collapse, with the total of unread messages | Tested |
| Workspaces | Proxy: of the computer, none, fixed, PAC file; password asked and never saved | Fixed proxy with password tested |
| Links | Stay, sign-in, default browser, blocked | Tested |
| Security | HTTPS certificate button | Tested; intercepted traffic seen live, public certificates seen on a Mac |
| Resources | Page loaded only at the first click | Tested |
| Resources | Real memory and processor use, total and per service, and whether the graphics card is used | Tested on Linux; on macOS only the reading of the numbers |
| Resources | Sleeping services checked for news from time to time | Tested by hand from the menu; the timer only as a rule |
| Resources | Hibernation by hand or after a time, last view until the page is complete, also over the loading screen of the site | Tested with a local site; the timer only as a rule |
| Resources | A page that is stuck does not stop the others from sleeping, and closes when it is hibernated by hand | Tested |
| Resources | Time left before a service sleeps or looks for news, and its memory, in the label under the pointer | Tested, with a simulated battery |
| Resources | Memory limit of 1.5 GB: one service at a time sleeps, chats last, never those just used | Rule tested, seen working with seven real sites |
| Resources | Fast wake-up: files and compiled code on disk, start when the pointer rests on a service | Tested; times measured with real sites, without signing in |
| Energy | Energy saver on battery, times and lowest charge chosen by the user; what is "Always awake" ignores them | Tested with a simulated battery; to be checked on a laptop |
| Notifications | On or off per service, hours per weekday | Tested |
| Notifications | Filter by words, for all services or one | Tested |
| Notifications | List with the reason of each decision | Tested |
| Notifications | A click opens the service and the chat | Tested with a local site and a simulated click. Not the chat, when the notification came from a background worker that the browser has stopped since |
| Notifications | Test button, and a warning when the system refuses them | Tested with a simulated refusal; to be checked on a Mac |
| Notifications | Do not disturb, with a duration | Tested |
| Notifications | A dot on the icon in the system bar when something is unread, with the count under the pointer | What the icon is asked to show is tested; not seen on a real Mac or Windows |
| Notifications | Unread count from the icon number or the title | Tested; on Telegram only with a count made by hand |
| Notifications | A site can ask which of its notifications are still there, replace them and close them, as Telegram does before each one | Tested with a local site; with the real Telegram not |
| Notifications | Sites always hear that notifications are allowed, whatever the app then holds back | Tested; not inside frames, where the browser answers |
| Notifications | Only who writes and the service, without the text of the message | Tested with a local site; what each real site writes in the title not |
| Window | The icon in the system bar can be hidden from its menu or from the settings; opening the app again shows the window | Tested, with a simulated second opening; not seen on a real Mac or Windows |
| Privacy | Privacy mode from the bar, the menu, the system bar and a global shortcut | Button tested, the others not |
| Privacy | PIN, lock after a time without use, fingerprint on macOS | PIN tested, timer and fingerprint not |
| Windows | Service in its own window, copy of a page in a new window; a service with a window open does not go to sleep by itself | Tested, but not the copy |
| Daily use | Quick switch, find in page, downloads, zoom, right-click menu | First three tested |
| Daily use | Spell check | Not tested |
| Daily use | Backup and restore | Tested |
| Offline | A page and those that it links to saved as pictures with links, by hand, in the chosen width and theme (dark also for sites that have none), with a preview | Tested with a local site; one real news site opened by hand, without signing in |
| Offline | Section in the bar: a page opens with one click, its menu updates, changes or removes it | Tested |
| Offline | Small browser, opened with `+`: a site is looked at, its questions are answered, then it is saved. Cookies, sign-ins and cache of its own, deleted with one button | Tested with a local site; signing in with Google or in a window of its own not tried |
| Offline | Reader: links marked on request, pages already read, zoom, light and dark, pages to keep, search in all the copies | Tested, except the zoom |
| Offline | Pages are read only while the app is not used for some minutes, chosen by the user; an update started by hand begins at once, then waits too | Tested, with the clock moved forward |
| Offline | Automatic updates every 2 or 6 hours, or every day at a time | Tested; the time only as a rule |
| Offline | Pages that load while they are read, down to the end | Tested with a local site |
| Offline | Window as wide as the saved pages, on request | Tested on Linux, except from a maximized window or the whole screen |
| Offline | Bar with the pages of each level, the space already taken, the time left, ring on the page in the bar, stop when the site asks to slow down | Tested; the time left only as a rule |
| Offline | Wait between two pages chosen by the user, from none to 15 seconds, and from 1 to 64 pages read at the same time | Tested with a local site; the length of the wait only as a rule |
| Offline | Number of copies and space chosen by the user, all deleted with one button | Tested; the limit of the space only as a rule |
| Look | English, German, Spanish, French, Italian and Simplified Chinese: that of the computer, or one chosen in the settings | Tested; the translations are still to be read by native speakers |
| Look | Version of the app and its date, in small at the bottom of the settings | Tested |
| Look | Toolbar in the bar of the window, with empty space on the left to move it | Tested on Linux, except moving the window with the mouse; on macOS and Windows, only by hand |
| Look | Sound, mute and sleep shown as icons, also in the narrow bar | Tested |
| Look | Light, dark and black; sites follow; dark colors forced on a service | Tested |
| Look | Bar on the left, right or top, resizable, only initials when narrow | Tested |
| Look | 13 palettes and free colors, separate for light, dark and black | Tested |
| Sound | A service that plays sound is never put to sleep by the app | Tested with real sound |
| Sound | Mute everything from the settings, or one service | Tested through do not disturb |
| Questions | A question from the button Ask of the bar, which is there on any page, from Home or with Ctrl/Cmd+K is written and sent in a new chat of two services side by side. The pages are new and use the sign-in of the services, whose own pages are not touched; they wait while a service is looked at, and go away with one button. The two services are chosen under the question, or in the settings. Nothing is written over a text already there, under a warning, or on a sign-in page, and the reason is told | Tested with local pages; the real sites not |
| Network | One switch closes every page and refuses every connection, also of background workers and after a restart; the offline copies can be read | Tested with a local site that keeps connections open, a download and a separate window; a real call not |
| Calls | Microphone, camera and screen sharing on request. For microphone and camera a yes is kept, until it is taken back in the settings | Refusals tested, a yes that stays after a restart with a simulated microphone, and sharing a screen of a local site on Linux and Windows; real calls not |
| Installation | `npm run install:mac` puts a local build in Applications, or in that of the home without administrator rights | Installed and opened by the checks on GitHub; a Mac with the rules of a company, only by hand |

## Known limits

- Services never opened receive no messages. Sleeping ones find them at the next check.
- No passkeys, fingerprint or security keys to sign in to sites. An account that accepts nothing else cannot be used.
- WhatsApp allows one page per account: no copy in a new window, and only once per workspace.
- Pages of the same site in one workspace can share a process: then their memory is one number for all.
- Pages of the same site in one workspace share the account, so each can show the same notification.
- Volume can only be on or off: the browser engine offers no level per page.
- "Black" is a look of the app. Sites only know light and dark.
- After leaving a service through a redirect, links stay in the window until "Back to start".
- Unread counts exist only for sites that give them, on their icon or in their title.
- No sites that need a personal certificate.
- Offline copies are pictures: videos, menus, comments that open and the search of the site do not work in them. Pages longer than 20,000 points are cut, and what waits behind a "Load more" button is missing.
- Offline updates need the app open and the computer awake: with the lid closed nothing is saved.
- Some sites forbid automatic reading, or stop it. The app does not go around it.

- Spotify cannot play music inside the app: it needs a copy protection that standard Electron does not have.
- WeChat does not allow the web version for every account.
- After a restart, services open one at a time: with many of them, the messages of the last ones arrive some minutes later.

## Next

See [TODO.md](TODO.md).
