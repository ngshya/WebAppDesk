# Decisions: Pages, sign-ins and network

Links, sessions, identity of the browser, certificates, proxy, sites in the list. How to write one: [DECISIONS.md](../DECISIONS.md).

| # | Date | Decision | Reason |
|---|---|---|---|
| 3 | 2026-12-25 | One persistent session for each workspace | Shared sign-ins inside, full separation outside |
| 5 | 2026-12-25 | A service cannot be dragged to another workspace | It would lose its sign-in by a slip of the mouse |
| 6 | 2026-12-26 | Redirects are not blocked | Company sign-ins pass through sites that cannot be listed in advance |
| 7 | 2026-12-26 | Links from a sign-in page stay in the window | Same reason as 6 |
| 8 | 2026-12-26 | Certificates are checked with a new temporary session | Tried: Chromium remembers its answer for the whole session, even after closing connections. After a change of network it would show an old result |
| 9 | 2026-12-26 | Automatic certificate check at most every 5 minutes per site | Current enough, without a request at every click |
| 10 | 2026-12-26 | The app and Electron names are removed from the browser identification | Some sites refuse unknown browsers. No other browser is imitated |
| 11 | 2026-12-26 | Spell check off outside macOS | Dictionaries would be downloaded from Google without asking |
| 15 | 2026-12-26 | Google services and Google sign-in pages see the full identity, with Electron and the app. Limits decision 10 | Tested with an address that does not exist: cleaned identity refused 2 times out of 2, full identity accepted 2 out of 2. Pretending to be Chrome is what Google refuses |
| 16 | 2026-12-26 | Passkeys and security keys are refused at once | macOS gives passkeys only to signed apps listed by the site. Without this, the page waits forever. The site can offer another method |
| 17 | 2026-12-26 | The certificate check uses `net.request`, not `session.fetch` | An error after the headers of a HEAD answer reached nobody and showed a dialog |
| 23 | 2026-12-26 | The proxy belongs to the workspace, not to the service | Services of one workspace share the session, and the proxy is a property of the session |
| 24 | 2026-12-26 | The certificate check uses the proxy of the workspace | The proxy may be the one that reads the traffic |
| 25 | 2026-12-26 | "Forgot PIN" signs out everywhere | A PIN that can be skipped would protect nothing |
| 27 | 2026-12-26 | Only common documents can be opened from the list of downloads | Programs and pages are shown in their folder, so that opening them is a choice |
| 36 | 2026-12-26 | Standard Electron, without Widevine | The version with it (castLabs) is behind in security fixes and needs its own signature. Spotify cannot play music inside the app |
| 41 | 2026-12-26 | Cookie encryption stays off in the packages for now | Without a stable signature macOS would ask for the keychain password at every update |
| 69 | 2026-12-26 | A page that finds no network tries again: after 4 seconds, then less often up to 3 minutes, and at once when the network is back | It stayed on the error for ever, also after the computer woke up. Never for certificates: they do not repair themselves |
| 70 | 2026-12-26 | A crashed page is loaded again by itself, up to 3 times in 10 minutes | In the background nobody would notice. More often than that, it would only use the processor |
| 82 | 2026-12-26 | Spotify is no longer in the list. Completes 36 | Asked by the user: it cannot play music here. The edition of Electron that could was 45.5.0 when ours was 45.8.2, and needs an account of the user. Who has already added it keeps it |
| 83 | 2026-12-26 | Two Copilots in the list: copilot.com and copilot.cloud.microsoft, each keeping the addresses of the other inside | The first is where copilot.microsoft.com sends now, the second is the one Microsoft gives for work accounts. Opened by hand, without signing in |
| 98 | 2026-12-26 | The same site can be there several times in a workspace, except WhatsApp. Replaces 4 | Asked by the user: two pages of one account are useful, such as two conversations. WhatsApp stops the first page when a second one opens |
| 152 | 2026-12-28 | The screen is asked with its own question, each time, before the list of what to share | Electron gives the same request for `getDisplayMedia` and for the old `chromeMediaSource`, which shows no list: a site could record the whole screen without asking. One click more in a call is the price |
| 154 | 2026-12-28 | "Cut the network" closes the pages instead of leaving them without network. New requests are cancelled and also sent to a proxy that does not exist; the workers of the sites are stopped through the debugger of an empty page. It never asks when it cuts, it asks when it gives back, and only that action changes it: not the settings, nor a backup | Asked by the owner. Measured: `closeAllConnections` leaves the connections in use open, the network emulation lets workers and the app out, and a worker goes on after its page is closed. A call does not use the proxy, so only closing its page ends it for sure |
| 160 | 2026-12-28 | Without network a page is tried again four times: after 5 seconds, then 1, 3 and 5 minutes. Then the message says so and the user tries by hand. When the network comes back, or the computer wakes up, it starts again. Replaces the times of 69 | Asked by the owner: an address that does not exist was asked for for ever. The return of the network is kept, or after an hour offline all the services would have to be opened one by one |
| 161 | 2026-12-28 | A site is checked again by itself after 30 minutes, counted for each workspace, and at once, if it is on the screen, when the network changes or the computer wakes up. Another network is seen by the addresses of this computer, compared every 5 seconds and never saved. The pages that gave up are tried again then too. Replaces 9, extends 160 | Two workspaces can go out through different proxies, and one check hid the other. Somebody in the middle arrives with a network, not with time: until now a new Wi-Fi was noticed up to half an hour later. A VPN that connects does not go through "offline", so the system says nothing of it |
| 163 | 2026-12-28 | The sessions of the certificate checks are used again: for another site, or for the same one after 31 minutes. Refines 8 | A session never goes away until the app is closed, and each check left about 650 KB behind. Tried with an own server: Chromium gives its old answer again for the same site. That it forgets it after 30 minutes was still being measured when this was written |
| 164 | 2026-12-28 | The question for a password closes with the page that asked | It stayed in front of the user, and the answer went nowhere |
| 168 | 2026-12-28 | The 31 minutes of 163 stay | Measured with an own server and one session: the old answer was still given after 29 minutes, and the certificate was read again after 31 |
