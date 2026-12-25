# Features

Status on 26 December 2026. "Tested" means covered by automatic tests.

## In version 0.1.1

| Feature | Status |
|---|---|
| Any number of workspaces, free names and colors, separate sign-ins | Tested |
| 16 ready-made services, plus any other site | Tested; addresses of the services opened by hand: Telegram, WhatsApp, Slack, Teams, Claude, Gemini |
| Same service twice in different workspaces | Tested, and confirmed with two real WhatsApp accounts |
| Page loaded only at the first click | Tested |
| Reorder inside a workspace by dragging | Rule tested, dragging not |
| Link rules: stay, sign-in, default browser, blocked | Tested |
| Sign-in windows | Tested with a local site |
| Google sign-in | The browser check passes; complete sign-in to be confirmed |
| Back to start, reload, open in browser, zoom, Cmd/Ctrl+1 to 9 | Back to start and reload tested |
| HTTPS certificate button | Tested for invalid and for http; intercepted traffic seen live; "no sign of interception" seen on a Mac with WhatsApp and Teams |
| Unread count in the side bar and on the app icon | Side bar tested; reads the page title, so not every site has it |
| Microphone and camera on request | Rule tested, dialog not |
| Settings, sign-ins and window size kept after a restart | Tested, except window size |
| Message and retry when a page fails or stops | Tested |

## Known limits

- Services not opened yet send no notifications.
- Clicking a notification does not open its service.
- No passkeys, fingerprint or security keys to sign in to sites. An account that accepts nothing else cannot be used.
- No screen sharing in calls.
- No sites that need a personal certificate or a proxy password.
- Workspaces cannot be renamed or deleted; services cannot be edited.
- After leaving a service through a redirect, links stay in the window until "Back to start".
- Spell check only on macOS.

## Next

1. Daily use: edit services, rename and delete workspaces, return to start after inactivity, resizable bar.
2. Resources and alerts: memory use, hibernation with last view, hours per weekday, notification filter.
   - Memory use: total of the app always visible, detail per service on click, sorted from the largest, with "Hibernate" next to each one.
   - Source: `app.getAppMetrics()`, joined to the pages through the process of each frame. Memory shared between processes can be counted twice, so the values are shown as estimates.
   - Built before hibernation, to measure how much memory hibernation really frees.
3. Privacy: Privacy mode, tray icon, PIN lock.
4. Finishing: quick switch, downloads, find in page, spell check, backup, light and dark themes.
5. Later: bar on top or right, sound per app, proxy, black theme, separate chat windows, mobile.
