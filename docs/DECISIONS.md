# Decisions

Newest last. Do not rewrite an old one: add a new one that replaces it.

| # | Date | Decision | Reason |
|---|---|---|---|
| 1 | 2026-12-25 | Electron and TypeScript | One browser engine on macOS, Linux and Windows. Tauri uses a different engine on each system |
| 2 | 2026-12-25 | Desktop first, mobile later | Rules live in `src/core`, without Electron, so they can be reused |
| 3 | 2026-12-25 | One persistent session for each workspace | Shared sign-ins inside, full separation outside |
| 4 | 2026-12-25 | The same site only once per workspace | Two copies would share the sign-in, so they would be the same account |
| 5 | 2026-12-25 | A service cannot be dragged to another workspace | It would lose its sign-in by a slip of the mouse |
| 6 | 2026-12-26 | Redirects are not blocked | Company sign-ins pass through sites that cannot be listed in advance |
| 7 | 2026-12-26 | Links from a sign-in page stay in the window | Same reason as 6 |
| 8 | 2026-12-26 | Certificates are checked with a new temporary session | Tried: Chromium remembers its answer for the whole session, even after closing connections. After a change of network it would show an old result |
| 9 | 2026-12-26 | Automatic certificate check at most every 5 minutes per site | Current enough, without a request at every click |
| 10 | 2026-12-26 | The app and Electron names are removed from the browser identification | Some sites refuse unknown browsers. No other browser is imitated |
| 11 | 2026-12-26 | Spell check off outside macOS | Dictionaries would be downloaded from Google without asking |
| 12 | 2026-12-26 | No interface framework | The interface is small. To review when it grows |
| 13 | 2026-12-26 | App tests run as a normal user, never as root | The sandbox does not start as root, and must not be turned off for tests |
| 14 | 2026-12-26 | On macOS, closing the window keeps the app running | Normal on macOS, and notifications continue. Quit with Cmd+Q |
| 15 | 2026-12-26 | Google services and Google sign-in pages see the full identity, with Electron and the app. Limits decision 10 | Tested with an address that does not exist: cleaned identity refused 2 times out of 2, full identity accepted 2 out of 2. Pretending to be Chrome is what Google refuses |
| 16 | 2026-12-26 | Passkeys and security keys are refused at once | macOS gives passkeys only to signed apps listed by the site. Without this, the page waits forever. The site can offer another method |
| 17 | 2026-12-26 | The certificate check uses `net.request`, not `session.fetch` | An error after the headers of a HEAD answer reached nobody and showed a dialog |
| 18 | 2026-12-26 | Notifications of the pages are replaced by the app's own | The only way to filter them before they appear. Those of background workers, which cannot be read, are shown only when no rule is active |
| 19 | 2026-12-26 | Order: Privacy mode, service, filter, hours. A service without rules is not filtered | Better one notification too many than an important one lost |
| 20 | 2026-12-26 | Last views and the notification list stay in memory only | They show private messages: they must not reach the disk. After a restart there is no last view |
| 21 | 2026-12-26 | A page that wakes up is loaded outside the visible area, not hidden | Browsers do not draw hidden pages, so it would never be complete |
| 22 | 2026-12-26 | Hibernation is off by default | A hibernated service receives no messages |
| 23 | 2026-12-26 | The proxy belongs to the workspace, not to the service | Services of one workspace share the session, and the proxy is a property of the session |
| 24 | 2026-12-26 | The certificate check uses the proxy of the workspace | The proxy may be the one that reads the traffic |
| 25 | 2026-12-26 | "Forgot PIN" signs out everywhere | A PIN that can be skipped would protect nothing |
| 26 | 2026-12-26 | The filter uses words and `*`, not regular expressions | A regular expression can be made endless by a hostile message |
| 27 | 2026-12-26 | Only common documents can be opened from the list of downloads | Programs and pages are shown in their folder, so that opening them is a choice |
| 28 | 2026-12-26 | Closing the window keeps the app running on every system. Replaces 14 | Notifications continue. It can be turned off; without a system bar icon the app quits |
| 29 | 2026-12-26 | Chats, mail and unknown services stay awake; the others sleep after 15 minutes. Replaces 22 | Least memory without losing messages |
| 30 | 2026-12-26 | Sleeping services are checked one at a time, every 30 minutes, never outside their hours | News without keeping them open. Doing it more often would cost more energy than leaving them open |
| 31 | 2026-12-26 | No spare Chromium process, and scripts optimized for size | Measured with three services: 803 MB before, 668 MB after. No loss of speed in a small test |
| 32 | 2026-12-26 | Memory is read from the system, not from Electron | Electron counts shared memory once per process: it showed 1315 MB where 803 were in use |
| 33 | 2026-12-26 | Leftover processes after hibernation are not killed by the app | They seemed to stay forever, but only because of the test driver. Without it they end in about 15 seconds |
| 34 | 2026-12-26 | Icons of the sites are drawn again inside the sandbox of their page | A malformed picture never reaches the app itself |
| 35 | 2026-12-26 | Palettes give only the character; lightness is corrected by the app | Any color of the user stays readable. Checked for 13 palettes and 39 free colors in the three themes |
| 36 | 2026-12-26 | Standard Electron, without Widevine | The version with it (castLabs) is behind in security fixes and needs its own signature. Spotify cannot play music inside the app |
| 37 | 2026-12-26 | The name stays WebAppDesk | The singular is the usual form in compound names |
| 38 | 2026-12-26 | Unexpected errors go to `errors.log`, and tests fail if there is one | Electron's own dialog stops the whole app |
| 39 | 2026-12-26 | On macOS the app is built on the user's own Mac | Without a paid Apple account, a downloaded app is blocked by macOS. One made on the same Mac is not |
| 40 | 2026-12-26 | Packages are made only with tools of the system and of the Electron project | Nothing unknown takes part in what signs or builds the app |
| 41 | 2026-12-26 | Cookie encryption stays off in the packages for now | Without a stable signature macOS would ask for the keychain password at every update |
| 42 | 2026-12-26 | No installer to double-click on macOS. Limits decision 39 | macOS blocks a file that comes from the web. The same steps from the Terminal are not blocked |
| 43 | 2026-12-26 | The charge comes from the browser, the rest from Electron | Electron does not know the charge. The browser says "charging, 100%" when it knows nothing: on battery, that answer counts as unknown |
| 44 | 2026-12-26 | On macOS and Windows only Electron says if the computer is on battery | A Mac plugged in can hold the charge at 80% without charging: it must not look like a battery |
| 45 | 2026-12-26 | Low battery is left 5 points above the limit | Without a margin the app would swing between two states |
| 46 | 2026-12-26 | While saving, the open service sleeps too if the window is hidden, and wakes up with it | Nobody is looking at it |
| 47 | 2026-12-26 | Animations of the sites are not touched | There is no safe way to slow them down without breaking some sites |
| 48 | 2026-12-26 | Unread counts come first from the number that a site gives for its icon, then from the title | Telegram gives it only in the first way. Read in the code of both its versions |
| 49 | 2026-12-26 | Notifications of background workers pass through the app too. Replaces the second part of 18 | Now they can be filtered, held back and listed like the others |
| 50 | 2026-12-26 | Do not disturb replaces "Mute all" in the bar | One button for notifications and sound. It comes before every rule and never touches a call. Sound alone is still in the settings |
| 51 | 2026-12-26 | The toolbar hides, and pushes the page down without resizing it | No space lost, no flicker, and no second view that would use more memory |
| 52 | 2026-12-26 | A shield in the bar warns about the connection | The certificate is in the toolbar, which now hides: a warning must be seen anyway |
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
| 65 | 2026-12-26 | The answer of the system to each notification is read and shown | macOS refuses those of apps that are not signed or not allowed, and says so only with an event. The list called them "shown" |
| 66 | 2026-12-26 | `npm start` signs Electron locally on macOS | Electron comes with a signature that macOS does not accept for notifications |
| 67 | 2026-12-26 | Sound counts as use, in any window and also when muted. The wait before sleeping starts when it ends | Music must go on while working elsewhere, also through the silence between two songs and "Hibernate all the others" |
| 68 | 2026-12-26 | Services with "Keep awake" open by themselves at start and after a low battery, one at a time and out of sight | They stayed closed until a click: their messages arrived only at the periodic checks |
| 69 | 2026-12-26 | A page that finds no network tries again: after 4 seconds, then less often up to 3 minutes, and at once when the network is back | It stayed on the error for ever, also after the computer woke up. Never for certificates: they do not repair themselves |
| 70 | 2026-12-26 | A crashed page is loaded again by itself, up to 3 times in 10 minutes | In the background nobody would notice. More often than that, it would only use the processor |
| 71 | 2026-12-26 | The address bar opens with a button on the open service, and then the page gets smaller. Completes 51 | The top edge was hard to reach. Open for long, it must not push the field of a chat out of the window |
| 72 | 2026-12-26 | Split view has two pages, and one of them is the one in use | Menus, search and address bar need one clear target. Choosing a service replaces the one in use, as a tab would |
| 73 | 2026-12-26 | Profiles are the hours of a workspace, not a new kind of object | The hours and the workspaces exist already. Outside them the workspace is silent and sleeps |
| 74 | 2026-12-26 | "Unread" is a part of the panel of the bell | One place for what has arrived, and no other button |
| 75 | 2026-12-26 | A new user starts without services, and chooses them from the list. Replaces the seven chosen by the app | They were a guess. The list shows initials: the app does not contact the sites, or carry their logos |
| 76 | 2026-12-26 | Start at login is off, and is kept by the system | It is a choice of the user. It can also be changed outside the app |
| 77 | 2026-12-26 | Only clicks, keys and scrolling count as use, and the moment a page is left | The system sends mouse movements that nobody made to pages being hidden: they put off sleep |
| 78 | 2026-12-26 | The menu of a service says "Open on the left" and "Open on the right" | Asked by the user: no second step to put it on the right side. On a service already there, they swap the two |
| 79 | 2026-12-26 | Home is a part of the interface, not one more page, and shows how many messages there are but not who wrote or what | It costs nearly no memory, and can stay on a screen that others see |
| 80 | 2026-12-26 | "No service in use" means Home. The app starts there, unless the user prefers the last service | Nothing is loaded before it is chosen, apart from what must stay awake |
| 81 | 2026-12-26 | Electron stays | Asked by the user. Tauri and native apps use WebKit on macOS: the frame is lighter, but the sites are most of the memory, and those for calls are made for Chromium first. To be measured with a prototype only if memory is still a problem |
| 82 | 2026-12-26 | Spotify is no longer in the list. Completes 36 | Asked by the user: it cannot play music here. The edition of Electron that could was 45.5.0 when ours was 45.8.2, and needs an account of the user. Who has already added it keeps it |
| 83 | 2026-12-26 | Two Copilots in the list: copilot.com and copilot.cloud.microsoft, each keeping the addresses of the other inside | The first is where copilot.microsoft.com sends now, the second is the one Microsoft gives for work accounts. Opened by hand, without signing in |
| 84 | 2026-12-26 | The theme is chosen in Colors, no longer in General | Asked by the user: the colors belong to a theme |
| 85 | 2026-12-26 | One settings panel, "Memory and battery", in place of Resources and Energy. "Keep awake" is now called "Always awake", and the blur of the last view is in Privacy | Asked by the user. Both panels said when a service sleeps, with different words. A table shows each case, also the times that cannot be changed. No choice was lost |
| 86 | 2026-12-26 | Every sleep time can be chosen, also outside the hours of a workspace. A service says by itself if it receives messages. Replaces the fixed times of 73 and 85 | Asked by the user. Before, "never" was what told a chat from the others, so chats could not have a time of their own |
| 87 | 2026-12-26 | Work on `develop`; a merge into `main` publishes the version in package.json | Asked by the user. The version and its notes are checked before the merge, and the tag is made last: a failed release leaves nothing behind |
| 88 | 2026-12-26 | The release publishes the same files that its checks have built | What was tried is what is installed |
| 89 | 2026-12-26 | `npm run update` downloads with `gh` | It works with a private repository, and a file that does not come from a browser is not blocked by macOS |
| 90 | 2026-12-26 | Windows installer made with NSIS, for one user and without administrator. Limits decision 40 | Windows has no tool of its own to make one. NSIS is open and well known, and many company computers give no administrator rights |
| 91 | 2026-12-26 | Each release has files to double-click for macOS too, for Apple and Intel. Replaces 42 | Asked by the user. macOS stops the app the first time, but the user can allow it: the steps are in INSTALL.md |
| 92 | 2026-12-26 | `--quit` closes the open app | The Windows installer must replace files in use. Closing the window only hides the app, and ending it by force could lose data |
| 93 | 2026-12-26 | Every package is opened before it is published | The app tests use the code before it is packed: a package that does not start would go unnoticed |
| 94 | 2026-12-26 | On Windows the app completes its own shortcut in the Start menu | Without its identity there, Windows shows no notifications |
| 95 | 2026-12-26 | The interface has several languages, and follows that of the computer unless the user chooses one | Asked by the user. English is used for the languages that are missing |
| 96 | 2026-12-26 | The English text is the key of its translations, without a library | The code stays readable, nothing is added at run time, and a test finds what is missing or no longer used |
| 97 | 2026-12-26 | Code, comments, documents and commits stay in English | Asked by the user |
| 98 | 2026-12-26 | The same site can be there several times in a workspace, except WhatsApp. Replaces 4 | Asked by the user: two pages of one account are useful, such as two conversations. WhatsApp stops the first page when a second one opens |
| 99 | 2026-12-26 | The label of a service tells when it sleeps or looks for news, with the same facts that decide it | Asked by the user. A second calculation would sooner or later say something else. It is asked when the pointer arrives, so nothing runs in the meantime. The memory limit can still put a service to sleep before |
| 100 | 2026-12-26 | On a Mac, who cannot write in the Applications folder of everyone gets the app in the one of the home | Asked by the user: the installation stopped at the last step. The guide says to ask who manages a company Mac first |
| 101 | 2026-12-26 | A page has 5 seconds to answer the app. One that does not is never put to sleep by the app, and its process is ended when it is closed | Tried: a page in an endless loop stopped the turn of all the others, and could not be hibernated. Closed without ending its process, the next page of the same site went into it and was stuck too. It may hold unsent text, so only the user closes it |
| 102 | 2026-12-26 | The app draws the bar of its window, with the toolbar in it. Replaces 51 and 52 | Asked by the user: above our toolbar, the one of the system was wasted space. The page is always under it, so nothing moves or covers it. The system still draws the buttons of the window |
| 103 | 2026-12-26 | The left of the bar of the window is always empty | Asked by the user: with a full bar there was nowhere to take the window and move it. On Linux and Windows it holds only the button of the menu, which has no other place there |
| 104 | 2026-12-26 | One button beside Home shows or hides the address, and the choice is remembered. Replaces 71 | Asked by the user: a button on each service seemed to belong to that service. A problem with the connection is shown also when the address is hidden |
| 105 | 2026-12-27 | A page that wakes up with less than a quarter of its text is not complete while it shows a progress bar, or until nothing has changed for 4 seconds. At most 20 seconds, not 10 | Asked by the user: the loading screen of WhatsApp does not change for a while, so it passed for the page. No rule for a single site: it would break when the site changes |
| 106 | 2026-12-27 | Pages for offline reading are pictures, with their links and text over them. No copy of the HTML | Asked by the user: a picture stays faithful, while HTML needs files that may be missing without network. The interface also never runs code of a site |
| 107 | 2026-12-27 | Width and theme are chosen before saving, with a preview | Asked by the user: a picture cannot adapt later. "Both" takes two pictures of each page |
| 108 | 2026-12-27 | A copy holds the first page and those within 0 to 3 links, in the same domain. Links that sign out, buy, subscribe or download are never followed | Asked by the user. The app opens pages with the sign-in of the user, so it must not change anything |
| 109 | 2026-12-27 | Automatic updates only after 5 minutes without a click or a key in the app, on the charger, and with nothing playing. They wait as soon as the user is back. "Update now" starts at once | Asked by the user: they must not be felt. One page at a time, with a rest between them, also for the site |
| 110 | 2026-12-27 | Copies are kept on disk, not encrypted. An exception to 20, only for the pages that the user chose | Reading after a restart needs them. They are deleted with their service, their sign-in or with one button, and are not in the backup |
| 111 | 2026-12-27 | The number of copies to keep and the total space are chosen by the user. The last whole copy of each site always stays, and single pages can be kept | Asked by the user. Equal pictures of two copies are one file on the disk |
| 112 | 2026-12-27 | When a site asks whether a person is reading, the update stops and says so | That answer belongs to the user. Paywalls are not avoided either: the copy shows what the sign-in shows |
| 113 | 2026-12-27 | Between two pages there is a rest of 2 to 6 seconds. At the first "too many requests" the update stops, and does not start again by itself for 6 hours. The same wait follows a check that asks who is reading | Asked by the user. It is to weigh less on the site, not to pretend to be a person: the app does nothing else to avoid being recognised |
| 114 | 2026-12-27 | The bar of an update counts on the largest number of pages until all the links are known, then on the real one | Asked by the user: with 2 or 3 levels the total grows, and a bar that goes back tells nothing |
| 115 | 2026-12-27 | A ring beside Home follows only the updates started by the user | Those that start by themselves must not be noticed |
| 116 | 2026-12-27 | "Saved width" changes the width of the window only when asked, and closing the reader brings back the one before, unless the user has changed it | Asked by the user. The height is not touched: pages are saved whole. On a screen that is too narrow the page is made smaller |
| 117 | 2026-12-27 | The number of pages is told for each level of links, with "at least" while others can be found | Asked by the user: a total alone does not tell what it counts |
| 118 | 2026-12-27 | Before the picture the app reads each page down to the end, and there waits for what the site adds. It stops when nothing changes for 1.5 seconds, after 25 seconds, or at 20,000 points | Asked by the user: many sites load things only while the page is read. Some never end, so there are limits. Buttons such as "Load more" are not pressed: the app must not act in the name of the user |
| 119 | 2026-12-27 | Two addresses that differ only after `?` are one page when the site says so in its canonical link. Its other parts are not believed | Seen on a real news site: the place of an article in the home was in its address, so it was saved more than once. Many sites give the home as the canonical link of every page |
| 120 | 2026-12-27 | Before the picture, passages between images are made instant and all the images are loaded | Seen on a real news site: a carousel was caught while it was turning, with nothing in it |
| 121 | 2026-12-27 | A sleeping service with something to read shows its count in gray, without the icon of the sleep | Asked by the user: with both, the icons of the services were not in line. The label still says that it is asleep |
| 122 | 2026-12-27 | The address is always shown, and only the settings hide it. The button beside Home is gone. Its field has the color of the bar. Replaces 104 | Asked by the user. Who had it hidden sees it again: that was the default, not a choice. The shortcut shows it while it is in use |
| 123 | 2026-12-27 | While the mouse is pressed on a button of a list, the lists are not drawn again | A count that changed between the press and the release replaced the button, and the click was lost. Seen in a test on a Mac |
| 124 | 2026-12-27 | Offline pages have their own section in the bar, after the workspaces. A click opens the copy at once, the site only with "Open online". The title opens the list with the copies and the downloads. Replaces 115 | Asked by the user: they were reached only from Home. The ring of an update is now on its page, also for those that start by themselves: in their own section they disturb nobody |
| 125 | 2026-12-27 | An offline page can be of a site that is not a service. It is opened in a session of its own, with the proxy of the system | Reading a newspaper should not need a new service. The sign-ins of the workspaces are not shown to a site that has nothing to do with them |
| 126 | 2026-12-27 | `+` among the offline pages opens a small browser inside the app, and what is on it can be saved. Its session is the one where the copies are made, always apart from the workspaces, and a button deletes its cookies, sign-ins and cache | Asked by the user: questions about privacy, and a sign-in to a newspaper, are answered once by a person and hold for the copies. It has one page, and no permissions, downloads or windows: it is not meant to replace a browser |
| 127 | 2026-12-27 | The license is PolyForm Noncommercial 1.0.0, unchanged, with a condition of our own: what is shared stays free, with its source code, under the same terms. Commercial use only by agreement | Asked by the owner. No known license says both things for software: AGPL allows commercial use, PolyForm does not ask for the source code. So the project is "source available", and is not called open source |
| 128 | 2026-12-27 | The app tests are in three parts, each on a computer of its own and from a new app | Asked by the owner: six minutes one after the other, about two together. Balanced by their time, and near tests that need each other stay in the same part |
| 129 | 2026-12-27 | A release publishes the files that the pull request has already checked, when what is in `main` is the same to the last byte. Otherwise it builds them again | Asked by the owner: the same checks were done twice. The name of the files holds the content they are made from, and only a branch of this repository counts: a stranger could send files with any name from a copy |
| 130 | 2026-12-27 | The rest between two pages is chosen in the settings: none, up to 3, 6 or 15 seconds, 6 as before. It is counted from when the page stops asking to the site, so the time of the pictures is part of it. Changes 113 | Asked by the owner: many pages took too long. The stop when a site asks to slow down stays, whatever the choice |
| 131 | 2026-12-27 | From 1 to 4 pages are read at the same time, 1 unless the user chooses more. The first page is always read alone. Changes 109, that read one at a time | Asked by the owner. Most of the time of a page is waiting, so several can share it. Each is a hidden window: more than 4 would take too much memory, and ask too much of a site |
