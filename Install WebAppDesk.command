#!/bin/bash
# Double-click on macOS: builds the app on this Mac and puts it in Applications.
# An app made here is not blocked by macOS, unlike one downloaded from the web.
cd "$(dirname "$0")" || exit 1

# A double click does not load the settings of the terminal, where tools such
# as nvm say where Node is: ask the user's own shell.
SHELL_PATH="$("${SHELL:-/bin/zsh}" -ilc 'printf "\n%s\n" "$PATH"' 2>/dev/null </dev/null | tail -n 1)"
export PATH="$SHELL_PATH:/opt/homebrew/bin:/usr/local/bin:$PATH"

finish() {
  printf '\n%s\n\nPress Enter to close.\n' "$1"
  read -r _
  exit "$2"
}

MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)"
if [ "${MAJOR:-0}" -lt 22 ]; then
  open "https://nodejs.org/en/download"
  finish "Node.js 22 or later is needed. Install it from the page that has just opened, then double-click this file again." 1
fi

printf 'Installing WebAppDesk. The first time it takes a few minutes.\n\n'
if ! npm ci --no-fund --no-audit || ! npm run install:mac; then
  finish "The installation did not finish. Copy the text above to report the problem." 1
fi
open -b it.shuyi.webappdesk
finish "WebAppDesk is in Applications. You can delete this folder." 0
