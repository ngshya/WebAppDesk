# To do

Updated on 26 December 2026, after version 0.6.2. Nothing here is implemented yet.

## 1. To fix: messages can be lost

- [ ] Services with "Keep awake" are opened at start, one at a time. Now they stay asleep until clicked.
- [ ] A page that failed to load tries again by itself, also when the computer wakes up. Tested: 45 seconds after the network came back it was still showing the error.
- [ ] A page that crashes in the background is loaded again, with a limit on the attempts. Seen in the code, not tried.

## 2. To improve

- [ ] Start at login, chosen by the user.
- [ ] First start: the user chooses the services. "Add a service" shows a list with icons, and the technical fields under "Advanced".
- [ ] Bottom of the bar in one row: Downloads only when needed.
- [ ] Updates without zip and Terminal. It needs a place to download from, such as a private GitHub repository: to be decided by the user.

## 3. New features

- [ ] Split view: two services side by side.
- [ ] Profiles, such as Work and Home: at some hours a whole workspace is silent and asleep.
- [ ] "Unread" page: services with unread messages and the last notifications.

## 4. Later

- [ ] Signed packages for macOS, installer for Windows, cookie encryption.

## Ideas, not decided

- Send to: selected text goes to another service, with a warning when it leaves its workspace. The same warning when pasting.
- Ask all: one question to several AI assistants, side by side.
- Follow up: a notification becomes a reminder, with a link to its service.
- Private summary of the notifications, made by a model on this computer.
- Privacy mode by itself when the screen is shared from the app or an external display is connected.

## Not now

- Mobile, sync between computers, summaries made by an external AI service.
