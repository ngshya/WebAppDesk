# Features

Status on 26 December 2026, version 0.2.0. "Tested" means covered by automatic tests on Linux.
macOS and Windows are to be checked by hand.

| Area | Feature | Status |
|---|---|---|
| Services | 16 ready-made services, plus any other site | Tested; opened by hand without signing in: Telegram, WhatsApp, Slack, Teams, Claude, Gemini |
| Services | Edit name, initials, address and patterns; remove | Tested |
| Services | Reorder inside a workspace by dragging | Rule tested, dragging not |
| Services | Return to the start page after a time without use | Rule tested |
| Workspaces | Any number, free names and colors, separate sign-ins, rename, delete with their data | Tested |
| Workspaces | Proxy: of the computer, none, fixed, PAC file; password asked and never saved | Fixed proxy with password tested |
| Links | Stay, sign-in, default browser, blocked | Tested |
| Security | HTTPS certificate button | Tested; intercepted traffic seen live, public certificates seen on a Mac |
| Resources | Page loaded only at the first click | Tested |
| Resources | Memory in use, total and per service | Tested |
| Resources | Hibernation by hand or after a time, last view until the page is complete | Tested; the timer only as a rule |
| Notifications | On or off per service, hours per weekday | Tested |
| Notifications | Filter by words, for all services or one | Tested |
| Notifications | List with the reason of each decision | Tested |
| Notifications | A click opens the service and the chat | Not tested |
| Privacy | Privacy mode from the bar, the menu, the system bar and a global shortcut | Button tested, the others not |
| Privacy | PIN, lock after a time without use, fingerprint on macOS | PIN tested, timer and fingerprint not |
| Windows | Service in its own window, copy of a page in a new window | First one tested |
| Daily use | Quick switch, find in page, downloads, zoom, right-click menu | First three tested |
| Daily use | Spell check | Not tested |
| Daily use | Backup and restore | Tested |
| Look | Light, dark and black; sites follow; dark colors forced on a service | Tested |
| Look | Bar on the left, right or top, resizable, only initials when narrow | Tested |
| Sound | Mute everything or one service | Mute tested through Privacy mode |
| Calls | Microphone, camera and screen sharing on request | Refusals tested, real calls not |

## Known limits

- Services not opened yet, or hibernated, receive no messages.
- No passkeys, fingerprint or security keys to sign in to sites. An account that accepts nothing else cannot be used.
- A copy of a page in a new window is not possible with WhatsApp: it allows one window per account.
- Volume can only be on or off: the browser engine offers no level per page.
- "Black" is a look of the app. Sites only know light and dark.
- Notifications sent by background workers of a site are not shown while the filter, the hours, a mute or the lock are active.
- After leaving a service through a redirect, links stay in the window until "Back to start".
- Unread counts come from the page title: not every site has them.
- No sites that need a personal certificate.

## Next

1. Signed packages with automatic updates for macOS, Windows and Linux.
2. Split view, sync of the settings between computers.
3. Mobile.
