# Releases

Work goes to `develop`. A release is made by merging `develop` into `main`:
nothing else publishes anything.

```
short branch -> develop -> pull request -> main -> release vX.Y.Z
```

## Make a release

On `develop`, with everything committed:

```bash
npm version minor --no-git-tag-version   # or patch, or major
```

In `CHANGELOG.md` rename "Unreleased" to `[X.Y.Z] - YYYY-MM-DD`, and leave a new
empty "Unreleased" above it. Then:

```bash
npm run release:check
git commit -am "Version X.Y.Z"
git push
gh pr create --base main --head develop --title "Version X.Y.Z" --fill
```

The pull request checks the version, the notes, all the tests, and builds the
packages: they can be downloaded from the page of the checks and tried first.

"macOS app, for information" is not needed to merge: it can wait long for a free Mac.
When it has ended and is red, read it before the merge.

"macOS" is needed, and can fail because GitHub had no free Mac for 15 minutes. "Another Mac"
then runs it again by itself, up to three times: wait while it goes on. It never
repeats a check that really ran and failed.

"CodeQL", the check of GitHub on the pull request, is green also with new alerts of low or medium severity. Open it and read
how many there are before the merge.

Merge it with **"Create a merge commit"**. With "Squash" or "Rebase", `main` and
`develop` would no longer share their history, and the next pull request would
be full of false conflicts.

The files are those that the pull request has checked, so a minute or two later the
release is on GitHub. If `main` has changed in the meantime, or more than 7 days have
passed, they are checked and built again, and it takes longer.

The release comes with its tag, its notes and:

| File | For |
|---|---|
| `WebAppDesk-X.Y.Z-windows-x64-setup.exe` | Windows 10 and 11 |
| `WebAppDesk-X.Y.Z-mac-arm64.dmg` | Mac with Apple chip |
| `WebAppDesk-X.Y.Z-mac-x64.dmg` | Mac with Intel processor |
| `webappdesk_X.Y.Z_amd64.deb` | Linux Mint, Ubuntu, Debian |
| `WebAppDesk-X.Y.Z-mac-*.zip` | `npm run update` on a Mac |
| `SHA256SUMS` | Checks that a download is whole |

Which number: `patch` for repairs, `minor` for something new, `major` when old
settings can no longer be read.

The release is made when the pull request is **merged**, not when it is opened.
Every pull request to `main` needs a new version, so every merge makes a release.
If a file is missing, nothing is published.

How to install it: [INSTALL.md](INSTALL.md).

## Security scans

Each push to `develop` is looked at by "Security scan", in the workflow "CodeQL on develop". It is
red for any finding, and the summary of the run tells the file and the line. The
page "Code scanning" of GitHub shows only `main` and the pull requests to it.

## If something goes wrong

- **The checks of the pull request fail.** Repair on `develop` and push: the pull request follows.
- **The release fails after the merge.** For a passing problem, use "Re-run failed jobs". Otherwise repair on `develop` and merge again: the version is still free, because the tag is made last.
- **A released version is broken.** Do not change it. Open `hotfix/name` from `main`, repair, raise the patch number, open a pull request to `main`, then merge `main` into `develop`.

## Settings on GitHub

To do once, by hand:

1. Settings, General: make `develop` the default branch, and leave only "Allow merge commits".
2. Settings, Rules: for `main`, require a pull request and the checks "Ready for main", "Linux", "macOS" and "Windows", and forbid force pushes.
3. Settings, Rules: for `develop`, only "Restrict deletions" and "Block force pushes". Do not require the results of a scan there: they come after the push.

## What it costs

Public repositories pay nothing. For private ones GitHub Free includes 12 dollars
of machine time a month (December 2026): a minute of Linux costs 0.006, one of
macOS 0.062, and Windows is in between. That is why macOS and Windows are used
only for pull requests to `main` and for releases.
