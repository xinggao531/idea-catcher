# Idea Catcher: project guide

A voice notebook for iPhone. The user taps a mic and talks (often while walking the dog), and each note is saved with a timestamp, cleaned up and filed into a project by an AI. Screenshots get pinned to a per-project whiteboard. It is a web app added to the iPhone Home Screen, not an App Store app (see Decisions).

## Status (December 2026)

- `main` has the first version: capture, projects, notes, board, search, delete, backup/restore, Claude-only sorting. It is served guest-only from GitHub Pages at https://xinggao531.github.io/idea-catcher/.
- **PR #1** (`claude/peaceful-knuth-9vnnau`): lets the user pick Claude, ChatGPT or Gemini and the model. Open.
- **PR #2** (`claude/accounts-sync`): email/password accounts, "Idea Catcher cloud" sync, the server in `server/`, privacy and terms pages, Dockerfile, `fly.toml` and a GitHub Action that tests and deploys to Fly.io. Built on top of #1, so merging #2 brings in both; #1 can then be closed. Its test check passes.
- **Not deployed yet.** Before merging #2 the user needs to add the repo secret `FLY_API_TOKEN` (a Fly organization token). The first deploy creates the Fly app `idea-catcher-xinggao` and a 1 GB disk; if that name is taken, change `app` and `APP_URL` in `fly.toml`. The user has created a Fly account linked to GitHub.
- **Optional:** the Fly secret `RESEND_API_KEY` enables confirm-email and reset-password emails. Without a verified domain Resend can only send to the account owner's own address. There is no custom domain; the app uses `*.fly.dev`.

## Next up

1. Help the user merge #2 and get the first Fly deploy working; fix whatever the deploy step reports.
2. Add the other storage choices for signed-in users, which the user asked for ("both, user picks"): **Google Drive**, **bring-your-own Supabase**, then **Notion**. Notion can't be called from a browser (CORS, and OAuth needs a client secret), so it goes through the server as a relay that doesn't store notes. Settings already shows them as "coming next".
3. Ideas discussed but not requested yet: Sign in with Google, an iPhone Shortcut that opens straight into recording, a native SwiftUI app (needs the user's MacBook with Xcode).

## Layout

| Path | What it is |
| --- | --- |
| `index.html`, `styles.css` | Page shell and styles (light and dark mode, safe-area aware) |
| `app.js` | All screens: capture, projects, project notes and board, search, settings, account. Hash routing (`#/`, `#/projects`, `#/project/:id/:tab`, `#/search`, `#/settings`, `#/verify/:token`, `#/reset/:token`) |
| `ai.js` | Categories, the offline keyword sorter, and the Claude / ChatGPT / Gemini calls (PR #1) |
| `db.js` | IndexedDB (`projects`, `notes`, `images`), change tracking and tombstones for sync (PR #2), export/import |
| `sync.js` | Account API calls and the push/pull sync engine (PR #2) |
| `server/` | Node 22 server: `src/index.js` (routes, static files, security headers), `auth.js`, `db.js` (SQLite schema), `email.js` (Resend); `test/api.test.js` (PR #2) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home Screen install and offline cache. Bump `CACHE` in `sw.js` when shipped files change |
| `vendor/anthropic-sdk.js` | `@anthropic-ai/sdk` bundled for the browser with esbuild (no build step otherwise) |

## Conventions

- No framework and no build step: plain ES modules. UI is built with the `h()` helper in `app.js`; user text always goes through `textContent`, never `innerHTML`.
- The server has no npm dependencies (built-in `node:http`, `node:sqlite`, `node:crypto`). Keep it that way unless there's a strong reason.
- Write user-facing text in plain, friendly language. The user is not a developer: explain setup steps click by click and avoid jargon in chat.
- Never commit secrets. AI keys stay on the user's device (localStorage) and must never be sent to the Idea Catcher server.
- Don't put model IDs in commit messages or PR text.
- Work on a branch and open a PR; once PR #2 is merged, every push to `main` deploys to Fly.

## How it works

- **Capture:** the mic uses Safari's `webkitSpeechRecognition` (restarted on `onend`, since iOS stops after pauses); the iPhone keyboard's dictation is the fallback. A raw note is saved first under the project id `__pending`, then sorted, so nothing is lost if the phone locks.
- **Sorting:** the AI gets the note, any screenshot, and the list of existing projects, and must return JSON matching `SCHEMA` in `ai.js` (structured output): items with title, cleaned note, kind, tags, an existing `project_id` or a new project name and category, and an updated project summary. Claude models: `claude-opus-5-5` (default, low effort, server-side refusal fallback), `claude-sonnet-5-5`, `claude-haiku-4-5` (no effort or fallback params). ChatGPT uses Chat Completions with a strict `json_schema`; Gemini uses `generateContent` with `responseJsonSchema`. Their model lists load live from the user's key. Without a key or offline, `organizeOffline` files by keywords and marks notes `organizedBy: 'keywords'` for a later "Re-sort".
- **Storage modes:** guest (browser only); signed in with **Idea Catcher cloud** (synced through the server); signed in with **This device only**. Notes on the device are added to the account at sign-in; sign-out uploads anything unsaved, then clears the device.
- **Sync:** local writes stamp `updatedAt` and `_dirty`; deletes become tombstones that reads hide. `sync.js` pushes dirty records (screenshot files first, via `PUT /api/images/:id`), then pulls changes after a per-user sequence cursor. Last write wins per record. Sync runs about 2 s after a change, on app open, on returning to the foreground, on coming online, and every minute.
- **Server security:** scrypt password hashes; session tokens and email links stored only as SHA-256 hashes; `HttpOnly` `SameSite=Lax` cookie (`Secure` in production); rate limits on sign-up, login, reset and verification; forgot-password doesn't reveal whether an account exists; state-changing requests need the `X-Idea-Catcher: 1` header and a same-origin `Origin`; strict CSP and HSTS; only an allowlist of app files is served. The app and API share one address because Safari blocks cross-site login cookies.
- **Privacy:** `privacy.html` and `terms.html` describe exactly the above. Update them whenever what's stored or who receives it changes. Account deletion cascades to all of a user's rows.

## Testing

- Server: `cd server && npm test` (Node 22.13+) starts a real server on a temporary database. CI runs it on every PR.
- Browser: Playwright with an iPhone 14 viewport works well here (Chromium is preinstalled at `/opt/pw-browsers`). Mock `api.anthropic.com`, `api.openai.com` and `generativelanguage.googleapis.com` with `page.route`. For sync, run the server locally and use two browser contexts as two devices. Account-email links appear in the server log when `RESEND_API_KEY` is unset.
- The Docker image and the Fly deploy can't be tested from a cloud session (no Docker engine); they first run in the GitHub Action.

## Decisions and why

- **Web app, not App Store:** builds and runs without a Mac, Xcode or a $99/year developer account, and updates instantly. Trade-offs the user knows about: no Share-sheet extension, no background recording, less reliable speech recognition in Home Screen apps. A native SwiftUI version is possible later from the user's MacBook.
- **Separate repo:** the app first started inside the user's boss-fight game repo by mistake and was moved here.
- **Accounts:** the user chose simple email/password accounts on their own Fly.io server with SQLite over Google sign-in or Supabase Auth. Each AI provider is bring-your-own-key.
- **Notes for signed-in users:** the user wants both Idea Catcher cloud and the user's own storage (Drive, Supabase, Notion) as choices. Cloud was built first.
