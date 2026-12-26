# Install WebAppDesk

1. Open the [last release](https://github.com/ngshya/WebAppDesk/releases/latest). While the repository is private, sign in to GitHub with an account that can see it, or the page says "404".
2. Under "Assets", download the file for your computer:

| Computer | File |
|---|---|
| Windows 10 or 11 | `WebAppDesk-X.Y.Z-windows-x64-setup.exe` |
| Mac with Apple chip (M1 or later) | `WebAppDesk-X.Y.Z-mac-arm64.dmg` |
| Mac with Intel processor | `WebAppDesk-X.Y.Z-mac-x64.dmg` |
| Linux Mint, Ubuntu, Debian | `webappdesk_X.Y.Z_amd64.deb` |

`X.Y.Z` is the version. The `.zip` files are for `npm run update`: you do not need them.

3. Follow the steps for [Windows](#windows), [macOS](#macos) or [Linux](#linux).

The app is not signed by Microsoft or Apple yet: signing needs a paid account.
That is why Windows and macOS show a warning. Continue only with a file that
comes from the page above. You can also [check it](#check-a-download).

## Windows

No administrator is needed: the app is installed only for you.

1. Open the `setup.exe` file. If the browser says that it is not commonly downloaded, choose **Keep**.
2. If "Windows protected your PC" appears, choose **More info**, then **Run anyway**.
3. At the end choose **Finish**. Later you find WebAppDesk in the Start menu.

If there is no "Run anyway", the computer has a rule that blocks unsigned apps
(Smart App Control, or a rule of the company). On a company computer, ask who
manages it.

**Remove it:** Settings, Apps, Installed apps, WebAppDesk, Uninstall.

## macOS

Not sure which Mac you have? Apple menu, **About This Mac**: "Chip" means Apple
chip, "Processor" means Intel.

1. Open the `.dmg` file and drag **WebAppDesk** on **Applications**. Without administrator rights, drag it to the `Applications` folder of your home, and make that folder if it is missing.
2. Eject the disk, and open WebAppDesk from Applications.
3. macOS says that it could not verify the app. Choose **Done**, not "Move to Trash".
4. Open **System Settings**, **Privacy & Security**, scroll down to the message about WebAppDesk and choose **Open Anyway**. Then confirm.

Steps 3 and 4 are needed for each version installed from the `.dmg`, but not with
[`npm run update`](#update).

**On a company Mac,** if "Open Anyway" is missing or asks for an administrator,
ask who manages it: it is a rule of the company, not a fault. See also
[MacBook without administrator rights](#macbook-without-administrator-rights).

On your own Mac, if "Open Anyway" does not appear, use the Terminal. This
command takes away the mark of the download, for this app only:

```bash
xattr -dr com.apple.quarantine /Applications/WebAppDesk.app
```

If you put it in your home, write `~/Applications/WebAppDesk.app` instead.

### MacBook without administrator rights

If you cannot confirm "Open Anyway", build the app on that Mac. An app built
there was not downloaded, so macOS normally does not ask to approve it.

> On a company Mac, ask who manages it **before** you start. Installing without
> an administrator is not the same as having the permission: the app holds your
> work accounts, and a rule of the company can still block or report it.

1. Check that you have [Node.js 22](https://nodejs.org) and [git](https://git-scm.com). Both commands must answer with a version. If one is missing, ask for it to who manages the Mac.

```bash
node --version
```

```bash
git --version
```

2. Download the project. While the repository is private, git asks you to sign in to GitHub.

```bash
git clone https://github.com/ngshya/WebAppDesk.git
```

```bash
cd WebAppDesk
```

3. Install the tools of the project. They stay in its folder.

```bash
npm ci
```

4. Build the app and install it. The last line tells where it is: `~/Applications`, the folder of your home, when you cannot write in the one of everyone.

```bash
npm run install:mac
```

5. Open it. Later you find it also with Spotlight.

```bash
open ~/Applications/WebAppDesk.app
```

**Update it:** in the folder of the project, run these two commands, then step 4 again.

```bash
git pull
```

```bash
npm ci
```

If a download stops at step 2, 3 or 4, the network of the company may block GitHub or
npm: ask who manages it.

**Remove it:** quit it with Cmd+Q, and move it from Applications to the Trash.

## Linux

For Linux Mint 21, Ubuntu 22.04, Debian 12 or later, on Intel and AMD processors.

Open the `.deb` file and choose **Install**, or use the terminal:

```bash
cd ~/Downloads
sudo apt install ./webappdesk_*_amd64.deb
```

If you have downloaded more than one version, write the whole name of the file.
WebAppDesk is then in the menu, under Internet.

**Remove it:**

```bash
sudo apt remove webappdesk
```

## After the installation

- **Notifications.** Open the bell in the bar and choose **Test**. If nothing appears, choose **System settings** and allow WebAppDesk.
- **Closing the window** leaves the app running, so that messages arrive. To end it, use Quit in the menu of its icon near the clock, or Cmd+Q on a Mac.
- **Start at login** and the **language** are in the settings of the app, under General. At first the app uses the language of the computer.

## Update

The app does not update by itself. Services, settings and sign-ins stay.

**By hand:** download the new version and install it over the old one, with the
same steps. On a Mac quit the app first, then choose **Replace**.

**With one command**, on every system. It needs [Node.js 22](https://nodejs.org),
[git](https://git-scm.com) and the [GitHub command line](https://cli.github.com).
The first time:

```bash
gh auth login
gh repo clone ngshya/WebAppDesk
cd WebAppDesk
npm run update
```

Later, in the same folder:

```bash
git pull
npm run update
```

It downloads the last release, checks that the file is whole, closes the app
and installs it. On Linux it asks for your password, and an open app has to be
opened again by hand.

## Check a download

`SHA256SUMS`, in the same release, has the sum of each file. Compare it with the
sum of the file you have.

Windows (PowerShell):

```powershell
Get-FileHash .\WebAppDesk-*-setup.exe
```

macOS:

```bash
shasum -a 256 ~/Downloads/WebAppDesk-*.dmg
```

Linux:

```bash
sha256sum ~/Downloads/webappdesk_*.deb
```

## Your data

Removing the app leaves your settings and sign-ins, to find them again if you
install it later. To delete them too, delete this folder after quitting the app:

| System | Folder |
|---|---|
| Windows | `%APPDATA%\WebAppDesk` |
| macOS | `~/Library/Application Support/WebAppDesk` |
| Linux | `~/.config/WebAppDesk` |

## Build it yourself

With Node.js 22 and git, after `gh repo clone ngshya/WebAppDesk` and `npm ci`
in its folder:

| System | Command | Result |
|---|---|---|
| macOS | `npm run install:mac` | The app in Applications, or in that of your home [without administrator rights](#macbook-without-administrator-rights) |
| Linux | `npm run package:deb` | A `.deb` in `release` |
| Windows | `npm run package:setup` | An installer in `release`. Needs [NSIS](https://nsis.sourceforge.io) |
