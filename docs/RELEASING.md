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

Merge it with **"Create a merge commit"**. With "Squash" or "Rebase", `main` and
`develop` would no longer share their history, and the next pull request would
be full of false conflicts.

About 15 minutes later the release is on GitHub, with its tag, its notes and:

| File | For |
|---|---|
| `WebAppDesk-X.Y.Z-mac-arm64.zip` | Mac with Apple chip |
| `webappdesk_X.Y.Z_amd64.deb` | Linux Mint, Ubuntu, Debian |
| `SHA256SUMS` | Checks that a download is whole |

Which number: `patch` for repairs, `minor` for something new, `major` when old
settings can no longer be read.

## Install it

```bash
npm run update
```

It needs `gh`, signed in once with `gh auth login`. On a Mac do not open the zip
downloaded with a browser: without a paid Apple account macOS blocks it. This
command takes the same file without the browser, and checks its sum.

## If something goes wrong

- **The checks of the pull request fail.** Repair on `develop` and push: the pull request follows.
- **The release fails after the merge.** For a passing problem, use "Re-run failed jobs". Otherwise repair on `develop` and merge again: the version is still free, because the tag is made last.
- **A released version is broken.** Do not change it. Open `hotfix/name` from `main`, repair, raise the patch number, open a pull request to `main`, then merge `main` into `develop`.

## First time on GitHub

1. Create an empty private repository, without README, license or .gitignore.
2. In the folder of the project:

   ```bash
   git remote add origin git@github.com:OWNER/webappdesk.git
   git push -u origin develop
   git push origin main
   ```

   The push of `main` publishes the first release. It is the only time that `main` is pushed by hand.
3. Settings, General: make `develop` the default branch, and leave only "Allow merge commits".
4. Settings, Rules: for `main`, require a pull request and the checks "Ready for main", "Linux" and "macOS", and forbid force pushes. On a private repository this needs GitHub Pro. Without it nothing stops a push to `main`: it is up to who works on it.

## What it costs

Public repositories pay nothing. For private ones GitHub Free includes 12 dollars
of machine time a month (December 2026): a minute of Linux costs 0.006, one of
macOS 0.062. That is why macOS is used only for pull requests to `main` and for
releases.
