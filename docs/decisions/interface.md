# Decisions: Interface

Window, bar, Home, split view, colors, languages, icons. How to write one: [DECISIONS.md](../DECISIONS.md).

| # | Date | Decision | Reason |
|---|---|---|---|
| 12 | 2026-12-26 | No interface framework | The interface is small. To review when it grows |
| 28 | 2026-12-26 | Closing the window keeps the app running on every system. Replaces 14 | Notifications continue. It can be turned off; without a system bar icon the app quits |
| 34 | 2026-12-26 | Icons of the sites are drawn again inside the sandbox of their page | A malformed picture never reaches the app itself |
| 35 | 2026-12-26 | Palettes give only the character; lightness is corrected by the app | Any color of the user stays readable. Checked for 13 palettes and 39 free colors in the three themes |
| 72 | 2026-12-26 | Split view has two pages, and one of them is the one in use | Menus, search and address bar need one clear target. Choosing a service replaces the one in use, as a tab would |
| 73 | 2026-12-26 | Profiles are the hours of a workspace, not a new kind of object | The hours and the workspaces exist already. Outside them the workspace is silent and sleeps |
| 75 | 2026-12-26 | A new user starts without services, and chooses them from the list. Replaces the seven chosen by the app | They were a guess. The list shows initials: the app does not contact the sites, or carry their logos |
| 76 | 2026-12-26 | Start at login is off, and is kept by the system | It is a choice of the user. It can also be changed outside the app |
| 78 | 2026-12-26 | The menu of a service says "Open on the left" and "Open on the right" | Asked by the user: no second step to put it on the right side. On a service already there, they swap the two |
| 79 | 2026-12-26 | Home is a part of the interface, not one more page, and shows how many messages there are but not who wrote or what | It costs nearly no memory, and can stay on a screen that others see |
| 80 | 2026-12-26 | "No service in use" means Home. The app starts there, unless the user prefers the last service | Nothing is loaded before it is chosen, apart from what must stay awake |
| 84 | 2026-12-26 | The theme is chosen in Colors, no longer in General | Asked by the user: the colors belong to a theme |
| 95 | 2026-12-26 | The interface has several languages, and follows that of the computer unless the user chooses one | Asked by the user. English is used for the languages that are missing |
| 96 | 2026-12-26 | The English text is the key of its translations, without a library | The code stays readable, nothing is added at run time, and a test finds what is missing or no longer used |
| 102 | 2026-12-26 | The app draws the bar of its window, with the toolbar in it. Replaces 51 and 52 | Asked by the user: above our toolbar, the one of the system was wasted space. The page is always under it, so nothing moves or covers it. The system still draws the buttons of the window |
| 103 | 2026-12-26 | The left of the bar of the window is always empty | Asked by the user: with a full bar there was nowhere to take the window and move it. On Linux and Windows it holds only the button of the menu, which has no other place there |
| 122 | 2026-12-27 | The address is always shown, and only the settings hide it. The button beside Home is gone. Its field has the color of the bar. Replaces 104 | Asked by the user. Who had it hidden sees it again: that was the default, not a choice. The shortcut shows it while it is in use |
| 123 | 2026-12-27 | While the mouse is pressed on a button of a list, the lists are not drawn again | A count that changed between the press and the release replaced the button, and the click was lost. Seen in a test on a Mac |
| 137 | 2026-12-27 | The icon is a drawer of a desk with three windows in it. `icon.svg` is its source, `icon-small.svg` up to 48 pixels, `tray.svg` for the bar of macOS | Chosen by the owner among ten drawings. Lines and shadows are lost when small, and macOS wants a single color |
| 155 | 2026-12-28 | A question from Home is typed with the keyboard of Electron in a new chat of two services, and sent. Only services that are not chats with people can be chosen, and a setting leaves the sending to the user. The app does nothing to look like a person: no invented pauses or movements, and it stops at warnings, sign-ins and checks | Asked by the owner. The address with the question is not used: on Claude and ChatGPT it only fills the box, and for Gemini none is documented. The terms of some sites may forbid programs that write: it is said in the settings |
| 156 | 2026-12-28 | A question is typed in one page at a time, up to three times while its box is empty, and a page that is still loading after 10 seconds is stopped. The site of the new chat is accepted also when the service was saved with other addresses. Adds to 155 | With the real Claude the text did not arrive. The cause is not certain: these are the weak points found. Electron runs no code in a page until it has ended loading |
| 157 | 2026-12-28 | A question opens pages of its own, in a panel over the services, with the session of the services chosen. They are not saved, never hibernate and are closed by the user, by the network switch, or by the next question. Replaces, in 155, the use of the pages of the services | Asked by the owner: the pages in use must stay where they are. A second page of the same session is already signed in, and the chat stays in the history of the service |
