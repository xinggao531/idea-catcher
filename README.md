# Train of Thought

A voice notebook for iPhone. Tap the mic, say what's on your mind while walking the dog, and it's saved with a timestamp, cleaned up and filed into the right project. Screenshots get pinned to a per-project whiteboard.

**Open on your iPhone:** https://idea-journal.fly.dev (with accounts, once deployed; see below) or the guest-only copy at https://xinggao531.github.io/idea-catcher/, then Safari › Share › **Add to Home Screen**. It opens full screen from its icon, like an app.

## What it does

- **Talk or type.** The big mic uses live speech recognition. When you tap stop you can add more, then tap Save note. The 🎤 on the iPhone keyboard also works in the text box.
- **Sorts itself.** Connect the AI of your choice in Account: **Claude**, **ChatGPT** or **Gemini**, with your own API key, and pick the model. Each note goes to that model, which:
  - splits a ramble into separate ideas when they're unrelated,
  - removes the "um"s and fixes mis-heard words without adding anything,
  - suggests it to the projects it might suit. Nothing is added to a project until you say so.
- **Location.** Each new thought remembers where you saved it, if you allow it. Town names are looked up on your device (data: GeoNames, CC BY 4.0).
- **Projects.** Start a post, a video, an app, something physical or an open canvas by describing the idea. The app finds your past thoughts that fit and says why. Each project has a page to write on, a board, and the thoughts that inspire it. Drag thoughts, photos and files onto the board as stickers, connect them with string, add links and files, and copy the text to paste into ChatGPT, Claude or anything else. A thought can be in several projects, and changing or deleting a project never changes your thoughts.
- **Camera-style capture.** The main screen is laid out like the iPhone camera: a blank canvas to talk or type on, a red record button, your latest note at the bottom left (tap it for all notes) and your account at the top right.
- **Take your time.** Stopping a recording doesn't save it. Record again, type or attach more, then tap *Save note*. Tap any saved note to edit it on the same screen.
- **Attachments.** Tap **＋** on the capture screen to take a photo, upload files (pictures, PDFs and so on, up to 8 MB each) or draw. They stay with the note. You can also add pictures, files, drawings, links and written cards straight to a project's board.
- **Draw.** A simple drawing pad with a pencil, squares, rectangles, circles, lines, arrows and text, for sketches and wireframes. Tap a drawing and choose *Edit drawing* to change it later.
- **Find it later.** The **Thoughts** screen lists every note. Search covers every note, tag, project, picture and file name.
- **Timestamps and delete.** Every note and image shows when you captured it, and each one can be deleted. So can whole projects, or everything at once from Account. Deleting a project keeps its thoughts.
- **Shows where notes are saved.** The main screen says whether you're signed in, and every note is marked as on this device, waiting to upload, or in your account.
- **Works offline.** With no signal or no key, notes are saved as they are and matched to projects by shared words. Use Account › *Re-sort* later to sort them properly.

## Accounts and where notes are stored

- **Guest (no account):** everything stays in the browser on that device. Use Account › **Export thoughts** now and then.
- **With an account** (email and password; sign up from the main screen or the Account screen), pick where notes go:
  - **Train of Thought cloud:** synced across all your devices through the Train of Thought server. Edits upload a couple of seconds after you make them; other devices pick them up when the app opens or every minute while it's open. If the same note is edited on two devices, the latest edit wins.
  - **This device only:** nothing is uploaded.
  - Google Drive, Supabase and Notion are planned next.
- Notes already on a device are added to the account when you sign in. Signing out uploads anything unsaved, then removes the notes from that device.
- **Export thoughts**, **Import thoughts** and **Delete account** are on the Account screen. Deleting removes the account, notes and screenshots from the server immediately.

AI settings need an account (except on a copy without the server, where keys stay on the device). For signed-in users, settings (including AI keys) are saved in the account, encrypted in the database, and keys are not written to the device; the server only stores the keys and never calls an AI with them. See [privacy.html](privacy.html) and [terms.html](terms.html); review them before inviting other people, since they're a plain-language starting point, not legal advice.

## Choosing the AI

| Provider | Get a key | Models |
| --- | --- | --- |
| Claude (Anthropic) | console.anthropic.com | Claude Opus 5.5 (default, smartest), Claude Sonnet 5.5 (about half the cost), Claude Haiku 4.5 (cheapest) |
| ChatGPT (OpenAI) | platform.openai.com/api-keys | Loaded live from your account when you save the key; pick any chat model |
| Gemini (Google) | aistudio.google.com/apikey | Loaded live from your account when you save the key; a current Flash model is picked to start |

For ChatGPT and Gemini you can also type a model ID. Every provider gets the same instructions and must answer in the same JSON format (structured output), so notes are filed the same way whichever you pick. Each note is one small request billed to your key. A ChatGPT Plus or Gemini app subscription doesn't include API access; you need an API key from the links above.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `styles.css` | Page shell and styles (three color themes) |
| `sketch.js` | The drawing pad |
| `avatar.js` | The profile photo, or one of nine little trains (`icons/train-*.png`) |
| `train.js` | The logo, and the pixel train on the Thoughts screen |
| `app.js` | Screens: capture, thoughts, search, account and settings |
| `projects.js`, `pinboard.js`, `board.js`, `related.js` | Projects: the screens, the board with its stickers, the data behind them, and finding related thoughts |
| `richtext.js`, `dialog.js`, `ui.js` | Shared pieces: formatted text, questions, sheets and icons |
| `places.js`, `places.bin` | The location of a thought and the list of town names |
| `ai.js` | The Claude / ChatGPT / Gemini calls that sort notes and find related ones |
| `db.js` | IndexedDB storage, change tracking for sync, export and import |
| `sync.js` | Accounts and Train of Thought cloud sync |
| `privacy.html`, `terms.html` | Privacy policy and terms |
| `server/` | Account and sync server (Node, SQLite) and its tests |
| `Dockerfile`, `fly.toml`, `.github/workflows/deploy.yml` | Fly.io hosting and automatic deploys |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home Screen install and offline support |
| `vendor/anthropic-sdk.js` | The official `@anthropic-ai/sdk`, bundled for the browser with esbuild |

## Server

`server/` is a small Node app with no dependencies (Node 22's built-in `http` and `sqlite`). It serves the web app and the account/sync API from the same address, which iPhones need for sign-in cookies to work.

- Passwords are hashed with scrypt; sessions and email links are stored only as SHA-256 hashes.
- Sign-in, sign-up and password reset are rate-limited, and "forgot password" never reveals whether an account exists.
- Each user's data is separated on the server, and requests from other websites are refused.

To run it locally (Node 22.13 or newer):

```sh
cd server
npm test     # starts a test server on a temporary database
npm start    # http://localhost:8080
```

Without `RESEND_API_KEY`, account emails (confirm email, reset password) are printed to the server log instead of sent.

## Deploying to Fly.io

Every push to `main` runs the tests and deploys (`.github/workflows/deploy.yml`). One-time setup:

1. In the Fly.io dashboard, add a payment card if asked, then create an **organization token** (Tokens page, or `fly tokens create org` on a computer with flyctl).
2. In this GitHub repo: Settings › Secrets and variables › Actions › **New repository secret**, name `FLY_API_TOKEN`, paste the token.
3. Merge to `main`. The first deploy creates the app `idea-journal` if it doesn't exist yet, and a 1 GB disk for the database. If that name is taken, change `app` and `APP_URL` in `fly.toml`.
4. Optional, for account emails: create a free [Resend](https://resend.com) account and API key, then in Fly add a secret `RESEND_API_KEY`. Until you verify a domain with Resend, it can only send to your own email address. With a domain, also set `EMAIL_FROM`, for example `Train of Thought <hello@yourdomain.com>`.
5. Optional, for stronger protection of saved AI keys: add a Fly secret `SETTINGS_KEY` with a long random value and keep a copy. Without it, the encryption key is a file (`settings.key`) on the same disk as the database. If you change or lose it later, people have to save their settings again.

The app is then at https://idea-journal.fly.dev. The GitHub Pages copy keeps working as guest-only.

## Limits

- iOS doesn't let web apps record in the background or appear in the Share sheet. To add a screenshot, open the app and pick it from Photos.
- Live speech recognition depends on Safari. If the big mic button doesn't respond, the keyboard 🎤 always works.
