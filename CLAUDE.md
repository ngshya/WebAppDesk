# Working rules for this project

- Before a change, read `docs/DECISIONS.md` and `docs/FEATURES.md`. After it, update them in the same commit.
- Write the test first. A rule that can live in `src/core` goes there, without importing Electron.
- Comment every module, exported function and non-obvious step. Explain why, not what.
- The interface is in English.
- Do not weaken any point of `docs/SECURITY.md` to make a test or a site work.
- Never print, log or commit cookies, messages or addresses of real pages.
- Run `npm test` and `npm run test:e2e` before each commit.
