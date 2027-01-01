# Changelog

What changes for who uses the app. Versions are numbered as in
[Semantic Versioning](https://semver.org).

## [Unreleased]

## [0.20.0] - 2027-01-01

### Added
- The icon in the system bar can be hidden, with "Hide this icon" in its menu or from Settings, General. The app keeps running and notifications arrive. To see the window again, open WebAppDesk as you do to start it.

## [0.19.0] - 2026-12-31

### Added
- Settings, Notifications: "Show who writes, but not the message". A notification then has only its title, almost always the person or the group, and the name of the service. The list of the bell keeps the whole text, and the filter still reads it.

## [0.18.3] - 2026-12-31

### Fixed
- Notifications of new messages that never arrived from Telegram, and from other sites that first ask which notifications are already there: the app left them without an answer, and they waited forever.
- Sites could believe that you had blocked their notifications while Do not disturb, Privacy mode, the filter, the hours or "sound off" were active, and turn them off in their own settings. Now they always hear that notifications are allowed, and only the app decides what you see. If a site had already turned them off, turn them on again in its settings once.
- A click on a notification sent by the background part of a site opened the service, but often not the chat.

## [0.18.2] - 2026-12-30

### Changed
- "Always awake" now means always: these services stay open also with low battery. They sleep only outside the hours of their workspace, if you gave it some. While it is on, "Hibernate after" of that service cannot be chosen, because it would not count.

### Fixed
- A service no longer goes to sleep while a window that it opened is still there, for example one where you are writing a message: the window was closed with it, and the text was lost. The wait starts when the window closes. "Hibernate all the others" leaves these services, and those moved to a window of their own.

## [0.18.1] - 2026-12-30

### Security
- The question that you ask to two assistants is handled more strictly when the app checks that it reached the page. Nothing could be misused before: it is a precaution, and nothing changes in use.

## [0.18.0] - 2026-12-29

### Added
- The version of the app and its date are written in small at the bottom of the settings.

### Changed
- A site that you allow to use the microphone or the camera no longer asks again after a restart. Settings, Privacy lists these sites, with "Ask again" to take it back. A "no" is still valid until you quit, and the screen is asked each time. Backups do not hold these permissions.

## [0.17.0] - 2026-12-29

### Changed
- A page that cannot be reached is tried again four times in about nine minutes, and no longer for ever. Then it tells you so, and waits for "Try again", for another network, such as a VPN that connects, or for the computer to wake up.
- The certificate of the page in use is checked again at once when you change network or the computer wakes up, and no longer up to half an hour later. Each workspace is checked on its own, because it can have its own proxy.

### Fixed
- A service that you open while the app is about to put it to sleep no longer goes to sleep in front of you.
- Writing in Chinese or Japanese, the Enter that ends a word no longer sends the question or opens a service.
- Checking certificates no longer leaves memory in use: about 650 KB each time, until the app was closed.
- With a full disk the right PIN opens the app again, and a PIN that cannot be saved is not accepted.
- Deleting a workspace no longer brings back settings changed while its question was open. If the app locks in the meantime, nothing is deleted.
- "Forgot PIN" also empties the list of the downloads. The files stay.
- The question for a password goes away when its page is closed.
- In the offline reader, a result of the search opens in front, no longer behind the list.

## [0.16.0] - 2026-12-28

### Changed
- A question opens new pages, and no longer uses those of your services, which stay as they are. The new pages share the sign-in of the services that you choose. "Close search" closes them and everything is as before; if you look at a service in the meantime, the answers wait under their own button in the bar.

### Fixed
- A question is no longer lost when the page draws its box again in the moment in which it is sent.

## [0.15.0] - 2026-12-28

### Added
- The button Ask, beside Home in the bar, writes a question for your two assistants from any page. Under it you choose which two services get it, or only one, and the choice is kept.

### Changed
- On Home, the list of the services opens under the field, without a window above. Ctrl/Cmd+K does the same there.
- In split view a button with words, "Close split view", goes back to one page.
- When a question does not reach a service, you are told why.

### Fixed
- A question gets lost less easily in pages that go on loading, that draw their text box again, or whose service was saved with other addresses. Tried only with local pages.
- The border of the chosen service in that list is no longer cut.

## [0.14.0] - 2026-12-28

### Added
- A question written on Home, or with Ctrl/Cmd+K, goes to two assistants side by side, each in a new chat: Claude and ChatGPT, or those chosen in the settings, General. The app also sends it, unless you turn that off. If a page is not ready, for example because it asks to sign in, the question is copied and you are told.
- Antigravity, the web version, is among the services ready to add.

## [0.13.0] - 2026-12-28

### Added
- The icon in the system bar has a dot when something is unread, and tells how many when the pointer rests on it. In Privacy mode it shows nothing.
- "Cut the network", in the bar, in the menus and with Ctrl/Cmd+Alt+Shift+X: closes every page and stops every connection of the app at once, without asking. It stays so after a restart, until you turn it back on. The offline copies can still be read. What was written and not sent is lost, and calls end.

## [0.12.1] - 2026-12-28

### Added
- While offline pages are being saved, the space that they already take is shown beside their number.

### Fixed
- The space limit of a copy counts all the pages, also those saved at the same moment.

### Security
- A site added to the app could record the screen without asking, with an old way of the browser. Now the app asks each time, before anything is recorded. All versions from 0.9.0 to 0.12.0 have this problem.

## [0.12.0] - 2026-12-27

### Added
- "Every day" can have its time, for example 07:00. If the app is closed or in use at that time, the copy is made as soon as possible.
- You choose after how many minutes without using the app the offline pages are read.
- When the app starts, the services that you have already used open once by themselves, one at a time, so their messages arrive. Then they sleep as usual.

### Changed
- A download waits while you use the app, also when you started it by hand, and goes on by itself. "Go on now" does not wait.
- For a new offline page the app proposes 2 levels of links, the dark theme, one copy, 1000 pages and 5000 MB. A copy can have up to 5000 pages.
- Offline pages take about 60% more space on the disk, and are saved in less time.
- A new icon: the windows of your apps in the drawer of a desk.

### Fixed
- Saved pages scroll smoothly also while others are being downloaded.
- The memory used to read saved pages is given back when you close them.
- After a restart, a service that sleeps shows it, and "Waking up" no longer speaks of a last view that is not there.

## [0.11.0] - 2026-12-27

### Added
- You choose how long to wait between two offline pages, in Settings, Offline reading: from no wait to 15 seconds.
- You choose how many offline pages are read at the same time, from 1 to 64. It starts from 4: about twice as fast as before. More pages use more memory.

### Changed
- Offline copies are made faster: pictures take less time, and the wait goes on while they are taken.

### Fixed
- While you write in a service, the check of a sleeping one no longer takes the cursor away.

## [0.10.0] - 2026-12-27

### Added
- Offline pages have their own section in the bar. A click opens the copy at once, and "Open online" goes to the site. A ring shows the progress of an update, a sign tells of a problem, and the right button opens a menu.
- `+` in that section opens a small browser: go to any site, answer its questions about privacy or sign in, then save it. The copies are made with the same answers.
- The small browser shares nothing with the workspaces. "Reset", there and in Settings, deletes its cookies, sign-ins and cache.
- The title of the section opens the list with copies, downloads and search, from anywhere.
- A license: free for noncommercial use, and what is shared must stay free with its source code. Commercial use needs an agreement.

### Changed
- The ring of the progress is on the page that is being saved, no longer beside Home.

### Fixed
- A click on a service is no longer lost when its count changes in that very moment.

## [0.9.3] - 2026-12-27

### Added
- Offline reading, for news and other sites to read. "Save for offline reading" in the menu of a service saves a page and those that it links to, up to 3 levels, always inside the same site. Pages are pictures with links that work: they look as they did, also without network.
- Before saving you choose the width of the pages and the theme: light, dark or both, with a preview.
- Copies can be updated by hand or by themselves every 2, 6 or 24 hours. By themselves they start only when you have not used the app for 5 minutes, and stop as soon as you come back.
- You choose how many copies to keep (1, 3, 7 or 14) and the space for all of them. "Keep" saves a single page from the cleaning, and one button deletes all the copies.
- "Saved width" in the reader makes the window as wide as the pages were when they were saved. When you close the reader, the window goes back.
- The number of pages is told also for each level of links, while saving and in the list of the copies.
- A bar shows how far a copy is and about how long it takes. For those that you start, a small ring beside Home shows it also while you use other services.
- Each page is read down to its end before the picture, also when the site adds text and photos little by little.
- Pages are read one at a time, with a rest of 2 to 6 seconds. If the site asks to slow down, the app stops at once and does not try again by itself for 6 hours.
- A site that does not open offers its last copy. A search looks in the text of all the copies.

### Changed
- The address is always shown, with the color of the bar. You can hide it in Settings, General. The button beside Home is gone.
- A sleeping service with unread messages shows its count in gray, in place of the sleep icon.

### Fixed
- When a service wakes up, its last view stays until the page is really back. Before, WhatsApp and others showed their own loading screen first.

## [0.9.2] - 2026-12-26

### Changed
- The bar of the window now holds the toolbar: no more space is lost to an empty bar. Its left part is always free, to move the window.
- One button beside Home shows or hides the address, instead of one on the open service. The choice is remembered.
- On Linux and Windows the menu of the app opens from the button at the top left.

### Removed
- The toolbar that appeared at the top edge of the page, and its choice in the settings.

## [0.9.1] - 2026-12-26

### Added
- The same site can be added several times in one workspace, for example two Claude conversations. They share the sign-in. Only WhatsApp stays one per workspace: it allows one page per account.
- With the pointer on a service, its label tells in how many minutes it goes to sleep or, if it sleeps, when it looks for news, and how much memory it uses. The times follow the charger, the battery and a low charge.
- On a Mac without administrator rights, `npm run install:mac` and `npm run update` install in the Applications folder of your home. The steps are in the installation guide.

### Fixed
- In a language other than English, the changes made in "Edit" of a service were not saved.
- A page that is stuck no longer keeps the other services awake, and "Hibernate" closes it. Before, only quitting the app did.
- With a proxy, the connection prepared while the pointer rests on a service waits until the proxy is set.
- The notification with the number of unread messages, after a check, is in the language of the app.

### Changed
- `errors.log` starts again when it reaches 1 MB, and the icon of a site is no longer read past its limit of size.

## [0.9.0] - 2026-12-26

### Added
- Installer for Windows, which needs no administrator.
- Disk images for macOS, for Apple chips and Intel processors.
- `npm run update` works on Windows too.
- Installation guide for each system.
- The app speaks German, Spanish, French, Italian and Simplified Chinese too. It follows the language of the computer, or the one chosen in Settings, General.

## [0.8.5] - 2026-12-26

### Added
- Releases on GitHub, and `npm run update` to install the last one.

## [0.8.4] - 2026-12-26

### Changed
- Every sleep time can be chosen, also outside the hours of a workspace.
- A service says by itself if it receives messages.

## [0.8.3] - 2026-12-26

### Changed
- One settings panel, "Memory and battery", in place of Resources and Energy.
- "Keep awake" is now "Always awake".

## [0.8.2] - 2026-12-26

### Added
- Copilot and Copilot for work.

### Changed
- The theme is chosen in Colors.

## [0.8.1] - 2026-12-26

### Removed
- Spotify from the list: it cannot play music in the app.

## [0.8.0] - 2026-12-26

### Added
- Home page: what to read, favorites, also in pairs, and memory.

## [0.7.1] - 2026-12-26

### Added
- The side of the split view is chosen from the menu of the service.

## [0.7.0] - 2026-12-26

### Added
- Split view, hours for a whole workspace, list of unread services, start at login.
- Button for the address bar beside the open service.
- Services are chosen from a list, several at once.

### Fixed
- Services to keep awake open by themselves after a restart.
- A page without network, or one that crashed, tries again by itself.

## [0.6.2] - 2026-12-26

### Fixed
- A service that plays sound is never put to sleep by the app.

## [0.6.1] - 2026-12-26

### Added
- Test button for notifications, and a warning when the system refuses them.

## [0.6.0] - 2026-12-26

### Changed
- Soft memory limit, one service at a time. Services wake up much faster.

## [0.5.0] - 2026-12-26

### Added
- Do not disturb, toolbar that hides, memory limit, order of the workspaces.

### Fixed
- Unread messages of Telegram are counted.

## [0.4.0] - 2026-12-26

### Added
- Energy saver on battery.

## [0.3.0] - 2026-12-26

### Added
- Periodic checks of sleeping services, icons of the sites, palettes, more services, packages for macOS and Linux.

## [0.2.0] - 2026-12-26

### Added
- Notifications with filter and hours, hibernation, privacy mode, lock, proxy, themes, windows and backup.

## [0.1.0] - 2026-12-26

### Added
- First version: workspaces with separate sign-ins, services, link rules, certificate check.
