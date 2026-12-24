# Train of Thought: project guide

A voice notebook for iPhone. The user taps a mic and talks (often while walking the dog), and each note is saved with a timestamp, cleaned up and filed into a project by an AI. Screenshots get pinned to a per-project whiteboard. It is a web app added to the iPhone Home Screen, not an App Store app (see Decisions).

**Name:** the app was called Idea Catcher until 23 December 2026. Only what people see was renamed: the repository, both web addresses, the Fly app, the IndexedDB name, the `X-Idea-Catcher` header and the backup format id (`idea-catcher`) keep the old name so existing notes, logins and backups keep working.

## Status (December 2026)

- `main` has everything: capture, projects, notes, board, search, backup/restore, a choice of Claude, ChatGPT or Gemini, and accounts with cloud sync (PR #2, merged 22 December 2026, which includes PR #1). GitHub Pages still serves a guest-only copy at https://xinggao531.github.io/idea-catcher/.
- **Fly app:** `idea-journal` (region `iad`), live at https://idea-journal.fly.dev since 23 December 2026 with accounts and sync, one machine and the 1 GB `data` disk.
- **Deploying:** after merging to `main`, the user opens Fly › idea-journal › Deployments, clicks Deploy, then **Start Deploy** (ignoring the yellow "merge new files" box). The GitHub Action's deploy step fails until the repo secret `FLY_API_TOKEN` is set; its test step still counts.
- Don't merge the `flyio-new-files` branch: Fly generated it, and its Dockerfile and `fly.toml` serve only the static files, without the accounts server.
- **Optional:** the Fly secret `RESEND_API_KEY` enables confirm-email and reset-password emails. Without a verified domain Resend can only send to the account owner's own address. There is no custom domain; the app uses `*.fly.dev`.

## Next up

1. Add the other storage choices for signed-in users, which the user asked for ("both, user picks"): **Google Drive**, **bring-your-own Supabase**, then **Notion**. Notion can't be called from a browser (CORS, and OAuth needs a client secret), so it goes through the server as a relay that doesn't store notes. The Account screen already shows them as "coming next".
2. Ideas discussed but not requested yet: Sign in with Google, an iPhone Shortcut that opens straight into recording, a native SwiftUI app (needs the user's MacBook with Xcode).

## Layout

| Path | What it is |
| --- | --- |
| `index.html`, `styles.css` | Page shell and styles (three themes, safe-area aware) |
| `app.js` | All screens: capture, projects, project notes and board, search, account (which holds the settings). Hash routing (`#/`, `#/notes` for all notes, `#/projects` for the same screen grouped by project, `#/kind/journal` and `#/kind/reference` for one kind of note, `#/note/:id` to edit, `#/project/:id/:tab`, `#/search` (old address, opens Notes with search open), `#/account` with `#/settings` as its old alias, `#/account/edit`, `#/verify/:token`, `#/reset/:token`) |
| `sketch.js` | The drawing pad (`openSketch()`): pencil, shapes, text, move/resize, eraser, undo |
| `avatar.js` | The Account picture (rounded square), top right: the profile photo, or one of nine train pictures supplied by the user (`icons/train-1.png` to `train-9.png`): fixed per account when signed in, random at each app open on the signed-out Account screen. Signed out, the top right says "Log in" instead (`accountLink()` in `app.js`) |
| `train.js` | The pixel train on the list screen: one wagon for each of the three latest notes, colored by kind |
| `theme.js` | Applies the color theme before the page is drawn |
| `dialog.js` | `ask()`, the app's own yes/no question. Don't use the browser's `confirm()`: Chrome adds "Suppress dialogs" to it |
| `ai.js` | Categories, the offline keyword sorter, and the Claude / ChatGPT / Gemini calls (PR #1) |
| `db.js` | IndexedDB (`projects`, `notes`, `images`), change tracking and tombstones for sync (PR #2), export/import |
| `settings.js` | The account settings: saving, refreshing and this device's copy |
| `sync.js` | Account API calls and the push/pull sync engine (PR #2) |
| `server/` | Node 22 server: `src/index.js` (routes, static files, security headers), `auth.js`, `db.js` (SQLite schema), `email.js` (Resend), `secrets.js` (encrypts saved settings); `test/api.test.js` (PR #2) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home Screen install and offline cache. Bump `CACHE` in `sw.js` when shipped files change; a new file also goes in its `SHELL` list and in the `Dockerfile` (a server test checks) |
| `vendor/anthropic-sdk.js` | `@anthropic-ai/sdk` bundled for the browser with esbuild (no build step otherwise) |

## Conventions

- No framework and no build step: plain ES modules. UI is built with the `h()` helper in `app.js`; user text always goes through `textContent`, never `innerHTML`.
- The server has no npm dependencies (built-in `node:http`, `node:sqlite`, `node:crypto`). Keep it that way unless there's a strong reason.
- Write user-facing text in plain, friendly language. The user is not a developer: explain setup steps click by click and avoid jargon in chat.
- Never commit secrets. Signed-in users' AI keys are stored in their account at the user's request (24 December 2026), always encrypted (`server/src/secrets.js`); never log them, put them in `/api/me` or an exported file, or call an AI from the server with them. Guests' keys stay on the device.
- Don't put model IDs in commit messages or PR text.
- Work on a branch and open a PR; see Status for how `main` gets to Fly.

## How it works

- **Wording:** the list screen is called Thoughts (`#/notes` in code); single items are still notes.
- **Layout:** the user designed the look of the capture and Thoughts screens (24 December 2026). Capture: the user's artwork top left (`wordmark()`: `icons/wordmark.png`, or `wordmark-dark.png` on Cream), Account top right, "What's on your mind?" (`.prompt`, shown while the text is empty), and a labelled bar with Thoughts, Record and Attach. Thoughts: notes under a heading per day (`byDay()`), with moving, deleting and the saving status in each note's ••• sheet (`noteMenu()`). This is the phone layout. There is no tab bar; other screens have a back arrow, and the notes screens a ＋ button, bottom right, for a new note. Stopping a recording never saves: the user taps Save note, so they can add more first. `fitCapture()` keeps the controls above the iPhone keyboard. While capture is open, `render()` only refreshes its Thoughts button, attachments and status, so typing and recording are never interrupted.
- **Laptop layout:** from 1024 px wide (`wide` in `app.js`) the user's own design (24 December 2026): a sidebar, a list, and the open page on cream paper in every theme. `renderDesk()` draws the three parts separately and `goDesk()` redraws only what an address change touches: list addresses (`#/notes`, `#/projects`, `#/project/:id`, `#/kind/journal`, `#/kind/reference`) leave the open page and a recording alone. The page is `captureView()` with the same pieces arranged by `pageLayout()`; it saves in place, and shows changes from other devices unless something unsaved is on it. A project's board opens on the right. Laptop styles are all in the last blocks of `styles.css`; the phone layout must not change with them.
- **Themes:** Pine (dark teal), Cream and Plum, picked in Edit preferences and saved with the other settings (`theme`). `theme.js` sets `<html data-theme>` before the page is drawn; the colors are variables at the top of `styles.css`, with `--bg` repeated in `theme.js` for the status bar. With no choice saved it follows the phone: dark is Pine, light is Cream. Always use the variables, never fixed colors.
- **Editing:** tapping a note opens `#/note/:id`, the same `captureView()` filled in, plus a title. Unsaved edits are kept in localStorage (`ic.edits`) and new attachments under the project id `__edit:<note id>` until Save; Back asks before discarding. Saving keeps the note's project.
- **Search:** `searchable()` puts a field below the tabs of the list screen; matches replace the list under it.
- **Capture:** the mic uses Safari's `webkitSpeechRecognition` (restarted on `onend`, since iOS stops after pauses); the iPhone keyboard's dictation is the fallback. Only one recognizer may run at a time; after three errors in a row it stops and `listenProblem()` says why, with the browser's error code. A raw note is saved first under the project id `__pending`, then sorted, so nothing is lost if the phone locks.
- **Sorting:** the AI gets the note, any screenshot, and the list of existing projects, and must return JSON matching `SCHEMA` in `ai.js` (structured output): items with title, cleaned note, kind, tags, an existing `project_id` or a new project name and category, and an updated project summary. Claude models: `claude-opus-5-5` (default, low effort, server-side refusal fallback), `claude-sonnet-5-5`, `claude-haiku-4-5` (no effort or fallback params). ChatGPT uses Chat Completions with a strict `json_schema`; Gemini uses `generateContent` with `responseJsonSchema`. Their model lists load live from the user's key. Without a key or offline, `organizeOffline` files by keywords and marks notes `organizedBy: 'keywords'` for a later "Re-sort".
- **Attachments:** pictures, drawings and other files all live in the `images` store. A note lists its own in `imageIds`; a note saved without words has `wordless: true` and is left off the board, where its attachments already show. Non-pictures have `file: { name, type, size }`, travel and are served as `application/octet-stream` downloads, and are never opened inside the app. While a note is being written its attachments have the project id `__draft`, which (like every id starting with `__`) is never uploaded.
- **Showing pictures:** always through `picture()` in `app.js`, which recovers when a blob link has died (iOS drops them in the background) or the stored picture is unreadable: read it again from IndexedDB, then `sync.restoreImage()`. `fetchMissing()` in `sync.js` retries missing downloads on every sync. Sync writes go through `db.change()`, one read-and-write step, so they can't overwrite a newer edit.
- **Profile photo:** a 256 px JPEG data URL, or the path of a train the user picked (`icons/train-3.png`), in the `users.photo` column, returned with the account so it also works offline.
- **Drawings:** an `images` record with a PNG `blob` like a screenshot, plus `drawing` (`{v, w, h, items}`, format at the top of `sketch.js`) so it can be edited. Editing sets `blobAt`, which tells other devices to download the picture again. The server skips records over 200,000 characters, so `sketch.js` simplifies long pencil lines. An unfinished drawing is kept in localStorage (`ic.sketch`).
- **Storage modes:** guest (browser only); signed in with **Train of Thought cloud** (synced through the server); signed in with **This device only**. Notes on the device are added to the account at sign-in; sign-out uploads anything unsaved, then clears the device.
- **Settings:** the user designed the look (24 December 2026): Account shows titled groups of rows, and `#/account/edit` is the "Edit preferences" page with dropdowns and Cancel / Save changes. Unsaved changes live in `settingsDraft` in `app.js`; the key is changed in a "Manage key" sheet. `settings.js` saves to the account first (`/api/account/settings`), then to this device's localStorage copy (without keys), and refreshes on app open and on returning to the foreground. At the user's request, Note storage only decides where notes go: a signed-in user's preferences are always in the account, and API keys are never written to the device (`useSessionKeys()` in `ai.js` holds them in memory; `settings.loaded()` is false until they arrive, and sorting waits in `settingsReady()`). Settings and keys found on the device are moved into the account by `settings.refresh()`; a key is only erased here once the account has it. One Edit button covers all preferences. AI settings need an account (`aiNeedsLogin()`): guests get keyword sorting and `guestAI()`, and a key they added earlier keeps working until removed; the server-less GitHub Pages copy keeps AI settings open. Account has only Export thoughts and Import thoughts (this device's copy); "Download my data" was removed at the user's request. "Sync now" is grey when `sync.isUpToDate()`. Encryption uses the optional Fly secret `SETTINGS_KEY`, else `/data/settings.key`.
- **Saving status:** `savedLabel()` says where a note is (on this device, waiting to upload, in your account): on the list only when it is waiting, otherwise in its ••• sheet. Also, Account shows the last sync. Signed-in users see no other status, at the user's request; guests get "Log in" at the top right (its form offers signing up) and `guestCard()` on the list. `refreshSaveStatus()` updates these in place after each sync attempt.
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
- **Notes for signed-in users:** the user wants both Train of Thought cloud and the user's own storage (Drive, Supabase, Notion) as choices. Cloud was built first.
