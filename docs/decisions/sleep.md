# Decisions: Sleep, memory and battery

When a service sleeps, wakes up and is checked, and what it costs. How to write one: [DECISIONS.md](../DECISIONS.md).

| # | Date | Decision | Reason |
|---|---|---|---|
| 20 | 2026-12-26 | Last views and the notification list stay in memory only | They show private messages: they must not reach the disk. After a restart there is no last view |
| 21 | 2026-12-26 | A page that wakes up is loaded outside the visible area, not hidden | Browsers do not draw hidden pages, so it would never be complete |
| 29 | 2026-12-26 | Chats, mail and unknown services stay awake; the others sleep after 15 minutes. Replaces 22 | Least memory without losing messages |
| 30 | 2026-12-26 | Sleeping services are checked one at a time, every 30 minutes, never outside their hours | News without keeping them open. Doing it more often would cost more energy than leaving them open |
| 31 | 2026-12-26 | No spare Chromium process, and scripts optimized for size | Measured with three services: 803 MB before, 668 MB after. No loss of speed in a small test |
| 32 | 2026-12-26 | Memory is read from the system, not from Electron | Electron counts shared memory once per process: it showed 1315 MB where 803 were in use |
| 33 | 2026-12-26 | Leftover processes after hibernation are not killed by the app | They seemed to stay forever, but only because of the test driver. Without it they end in about 15 seconds |
| 43 | 2026-12-26 | The charge comes from the browser, the rest from Electron | Electron does not know the charge. The browser says "charging, 100%" when it knows nothing: on battery, that answer counts as unknown |
| 44 | 2026-12-26 | On macOS and Windows only Electron says if the computer is on battery | A Mac plugged in can hold the charge at 80% without charging: it must not look like a battery |
| 45 | 2026-12-26 | Low battery is left 5 points above the limit | Without a margin the app would swing between two states |
| 46 | 2026-12-26 | While saving, the open service sleeps too if the window is hidden, and wakes up with it | Nobody is looking at it |
| 47 | 2026-12-26 | Animations of the sites are not touched | There is no safe way to slow them down without breaking some sites |
| 53 | 2026-12-26 | Memory limit, a sixth of the computer from 1.5 to 4 GB. Limits decision 29: chats can sleep too | Most of the memory belongs to the sites. Measured with seven services: small remedies save 17%, only sleep saves more |
| 54 | 2026-12-26 | Pages left for a minute give back what they can, and pages of one site share a process | The two remedies of that 17%: from 1181 to 979 MB, with everything still open |
| 55 | 2026-12-26 | "Low-end device" mode of Chromium is not used | It saved 50 MB more, but lowers the quality of pictures |
| 56 | 2026-12-26 | Memory limit of 1.5 GB for everyone. Replaces the size chosen in 53 | Asked by the user. One number is easier to understand |
| 57 | 2026-12-26 | The limit is soft: one service at a time, never one used in the last 10 minutes, 20 if the user wrote in it | Closing a chat between a message and its answer makes the app useless. Passing the limit for a while does not |
| 58 | 2026-12-26 | Scripts are no longer compacted. Replaces the second half of 31 | Measured again with real sites: it saved 15 MB of 1155, and pages loaded about 20% slower. The small test of version 0.3 was not enough to see it |
| 59 | 2026-12-26 | The compiled code of the sites is kept on disk from the first visit, and each workspace has up to 512 MB of files | With 58, pages are ready about 20% sooner |
| 60 | 2026-12-26 | A page that wakes up leaves one pixel in the window. Corrects 21 | Completely outside, the browser gave it no size and called it hidden: Telegram and YouTube stayed covered for 20 seconds, the longest time allowed |
| 61 | 2026-12-26 | A page is shown again when it has 80% of the text it had before | Waiting for the last detail made every wake-up slower |
| 62 | 2026-12-26 | A service starts to load when the pointer rests on it for 200 ms | It saves the time between the decision and the click. Not on battery |
| 63 | 2026-12-26 | One process for all the sites is not used | Tried: Chromium keeps different sites apart anyway, 1129 MB against 1143. It would also let one site see the memory of another |
| 64 | 2026-12-26 | Sleeping pages are not saved whole on disk | Chromium cannot save a running page and start it again. Their files, compiled code and sign-ins are on disk already |
| 67 | 2026-12-26 | Sound counts as use, in any window and also when muted. The wait before sleeping starts when it ends | Music must go on while working elsewhere, also through the silence between two songs and "Hibernate all the others" |
| 68 | 2026-12-26 | Services with "Keep awake" open by themselves at start and after a low battery, one at a time and out of sight | They stayed closed until a click: their messages arrived only at the periodic checks |
| 77 | 2026-12-26 | Only clicks, keys and scrolling count as use, and the moment a page is left | The system sends mouse movements that nobody made to pages being hidden: they put off sleep |
| 85 | 2026-12-26 | One settings panel, "Memory and battery", in place of Resources and Energy. "Keep awake" is now called "Always awake", and the blur of the last view is in Privacy | Asked by the user. Both panels said when a service sleeps, with different words. A table shows each case, also the times that cannot be changed. No choice was lost |
| 86 | 2026-12-26 | Every sleep time can be chosen, also outside the hours of a workspace. A service says by itself if it receives messages. Replaces the fixed times of 73 and 85 | Asked by the user. Before, "never" was what told a chat from the others, so chats could not have a time of their own |
| 99 | 2026-12-26 | The label of a service tells when it sleeps or looks for news, with the same facts that decide it | Asked by the user. A second calculation would sooner or later say something else. It is asked when the pointer arrives, so nothing runs in the meantime. The memory limit can still put a service to sleep before |
| 101 | 2026-12-26 | A page has 5 seconds to answer the app. One that does not is never put to sleep by the app, and its process is ended when it is closed | Tried: a page in an endless loop stopped the turn of all the others, and could not be hibernated. Closed without ending its process, the next page of the same site went into it and was stuck too. It may hold unsent text, so only the user closes it |
| 105 | 2026-12-27 | A page that wakes up with less than a quarter of its text is not complete while it shows a progress bar, or until nothing has changed for 4 seconds. At most 20 seconds, not 10 | Asked by the user: the loading screen of WhatsApp does not change for a while, so it passed for the page. No rule for a single site: it would break when the site changes |
| 121 | 2026-12-27 | A sleeping service with something to read shows its count in gray, without the icon of the sleep | Asked by the user: with both, the icons of the services were not in line. The label still says that it is asleep |
| 134 | 2026-12-27 | A service that loads never takes the keyboard by itself. Only a service that the user opens gets it | Reported by the owner: the check of a sleeping service took the cursor away from the text being written. The browser gives the keyboard to every page that loads, also out of sight |
| 143 | 2026-12-27 | After a restart each service used before opens once by itself, out of sight and one at a time, from 5 seconds after the start, then sleeps with the usual rules. Above the memory limit it is only checked and closed; with low battery or outside the hours of its workspace it waits. One never opened stays closed | Asked by the owner: messages must arrive without a click. Before, only those with "Always awake" opened, and the others were checked one a minute |
| 144 | 2026-12-27 | A service used before looks asleep from the start. Without a last view, the text is only "Waking up" | Reported by the owner: it spoke of waking up, but nothing said that it was asleep. Changes nothing of 20 |
| 165 | 2026-12-28 | Whether a service may sleep is looked at again just before it is closed, not only when it is chosen | A busy page takes up to 15 seconds to answer. Who came back to it in the meantime saw it go to sleep under the eyes |
