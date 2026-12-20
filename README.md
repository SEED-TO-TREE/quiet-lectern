# Quiet Lectern

**Read your AI sessions like books. The page only moves when your mouth does.**

![Word mode: my face, the mouth trace and the breathing trace on the left, the page on the right](docs/reading_along.png)

**[Watch the demo (2:55)](https://youtu.be/9RqWMOukcEs)**

AI output streams at you faster than you can read, so you skim it and type the next prompt. Quiet Lectern turns that around. Each Claude Code session is a book on a shelf, each answer is a chapter, and the text stays blank until you pull it in: one small, silent movement of your lips brings the next paragraph, or you read along under your breath and the words follow you. When you reach the end of a chapter, the reply box opens and your reply continues the session.

A lectern is where you read aloud. This one is quiet, so it works in a library or an open office: the camera reads the shape of your mouth, never your voice.

It uses the [Presage SmartSpectra SDK](https://github.com/Presage-Security/SmartSpectra) to read your mouth and your breathing from the Mac camera. No video is stored, and the microphone stays off unless you press the dictation button.

Built for the [Presage SmartSpectra SDK Challenge, Round Two](https://dev.to/challenges/presage-2026-12-09).

| | |
|---|---|
| ![The shelf: one book per session](docs/shelf.png) | ![Paragraph mode: one lip movement, one paragraph](docs/paragraph_pull.png) |
| **The shelf.** One book for each Claude Code session. | **Paragraph mode.** One small lip movement, one paragraph. Then it waits. |
| ![A table holds the page](docs/table_holds.png) | ![The end of a chapter](docs/chapter_read.png) |
| **Tables and code hold the page** until you pull again. | **The end of a chapter** says how it was read, and the reply box opens. |
| ![While the answer is written, other books are offered](docs/while_it_writes.png) | ![A file next to the page](docs/file_beside_page.png) |
| **While it writes,** Command 1, 2 or 3 takes you to another book that is ready. | **What it made** opens next to the page. |

**The panel with the camera picture is optional.** Press `S` to close it and `F` to hide the files, and only the page is left. Lips and breath work the same.

![Only the page, with a thin breathing line at the bottom](docs/page_only.png)

![The same chapter in six styles](docs/six_styles.png)

## Quick start

```bash
git clone https://github.com/SEED-TO-TREE/quiet-lectern.git
cd quiet-lectern
npm install
npm start                       # then open http://127.0.0.1:5174
```

1. **Try it without anything else.** In another terminal, in this folder: `curl --data-binary @README.md http://127.0.0.1:5174/text`. A book appears on the shelf. Open it and hold the space bar.
2. **Turn the camera on.** Get a free API key at [physiology.presagetech.com](https://physiology.presagetech.com), paste it into the **Setup** sheet on the page, open a book and choose "Turn on the camera". Move your lips once.
3. **Read your own Claude Code sessions.** Press **Connect** in the Setup sheet. From then on every session you run is a book, and you can reply from the page.
4. **Make it a Mac app.** `npm run app:install -- --yes` puts **Quiet Lectern.app** in `~/Applications`, with its own window and Dock icon. `npm run service:install -- --yes` starts it at login.

Needs macOS 14 or later on Apple Silicon and Node.js 22 or later. Details and how to undo each step are under [Setup](#setup).

## What it does

- **Shelf.** One book per Claude Code session, standing on a table. Books that work in the same folder stand together over a small plaque with the folder name, and each spine carries the start of your own first prompt. A book is faded while the AI is still writing, pulled forward when it holds a chapter you have not read, flush when you are done. There are no previews of what the AI wrote, no summaries and no notifications (the tab title carries a quiet count).
- **Run a finger along the shelf.** Books stand packed together; as the pointer passes, the ones near it lean out and rise, and the nearest shows what it is, where it works and when it was last active. The shelf can be narrowed to books worked on in the last 1, 6 or 24 hours or 7 days, and to one folder (every session of that folder).
- **Cover.** Picking a book shows what it is about, where it works, when it started and was last active, and a table of contents: your own prompts, with times and read marks.
- **New book.** A lit alcove at the end of the shelf (or "New book") opens a finder: choose a folder, write the first prompt, and a session starts.
- **Page.** Answers are typeset like a book: chapter title, paragraphs, numbered tables and code blocks with syntax colors. Unread text is blank paper. You can scroll back to anything already read.
- **Pull, do not scroll.** A small mouth movement opens the next word, sentence or paragraph (you choose the unit). The ink follows your set speed and rests at commas, sentence ends and paragraph ends. Stop moving and it stops. Look away and it waits.
- **Tables and code.** A table or code block shows itself when you reach it, and the page holds there. The text below comes only after your mouth has rested and moved again (or the space bar was let go and pressed again), so a table never slips past.
- **Show all.** For the times a careful read is not wanted, one button opens everything that is left. It is counted as opened by hand.
- **Reply from the page.** The reply box sits under the book and unlocks at the end of the chapter (one click opens it early, and that is recorded). Send continues the same session and the answer arrives as the next chapter, hidden. While it is being written you see what it is doing and can stop it, and you can write more replies ahead: they wait in line above the box, can be edited or taken back, and go out one at a time, each after the answer before it. Stopping, a failed run or a server restart holds the line until you send the next one.
- **Laid out like an editor.** Files of the session's folder on the left, the opened file in the middle, the book on the right. The files changed since the book began are listed first. Markdown is typeset in the reading style, code is colored, CSV becomes a table, pictures and PDF files are displayed. File names and links inside a chapter can be clicked. The file view is read-only, confined to that folder (a book without a folder of its own, such as pasted pages, looks into your home folder), never lists hidden files or folders, and never runs HTML. A picture named in an answer is not loaded by itself: it becomes a line you can click.
- **Live signals.** The **Signals** button (or `S`) opens a panel that shows, as it happens, what the SDK is reading: the mouth opening with the moments it pulled the page shaded, the chest breathing trace and breath count, whether you face the page, samples per second, and an optional camera preview.
- **Breath line.** Your chest breathing trace is drawn along the bottom edge of the page and counted. Ordinary breathing never turns the page; one long, deliberate exhale, while you are reading along, opens the rest of the paragraph you have begun (never a table or code block).
- **Styles.** Six color sets (Candlelight, Daylight, Sepia, Midnight, Studio, Terminal) with the same lettering in all of them, and a text size setting.
- **Works without the camera.** The space bar does everything the mouth does. Passages opened that way are counted separately as "by hand".

## Requirements

- macOS 14 or later on Apple Silicon (the SmartSpectra Node SDK requirement)
- Node.js 22 or later
- A Presage API key from [physiology.presagetech.com](https://physiology.presagetech.com) for the camera features
- Optional: [Claude Code](https://claude.com/claude-code) 2.1 or later, to read real sessions and to reply from a book

## Setup

```bash
git clone https://github.com/SEED-TO-TREE/quiet-lectern.git
cd quiet-lectern
npm install
npm start                       # http://127.0.0.1:5174
```

That is all it needs to run. Open http://127.0.0.1:5174: a **Setup** sheet shows what is ready and connects the rest from the page.

| Step | What it does | Where |
|---|---|---|
| Try it | Run `curl --data-binary @README.md http://127.0.0.1:5174/text` in this folder, open the new book, hold the space bar | no key needed |
| Camera | Paste a Presage API key. It is saved to `.env` in this folder | Setup sheet (or `cp .env.example .env` and edit it) |
| Your sessions | **Connect** adds four hooks to `~/.claude/settings.json`, after making a backup | Setup sheet (or `npm run hooks:install -- --yes`) |
| Like an app | An icon in Applications (and the Dock) that starts Quiet Lectern and opens it | `npm run app:install -- --yes` |
| Always on | Start at login and keep running | `npm run service:install -- --yes` |

Everything can be undone: **Disconnect** in the Setup sheet (or `npm run hooks:remove -- --yes`), `npm run app:remove -- --yes`, `npm run service:remove -- --yes`, and deleting `.env`.

Notes:

- The camera SDK installs only on macOS with Apple Silicon. On any other machine `npm install` still succeeds and Quiet Lectern runs with the space bar.
- Each hook has a 2 second timeout and continues on failure, so your sessions behave the same when Quiet Lectern is not running.
- Sessions you start from Quiet Lectern ("New book") appear even without the hooks.
- Any text can be piped in: `some-command | curl --data-binary @- http://127.0.0.1:5174/text`
- `npm run hooks:install` and `npm run service:install` without `--yes` only show what they would change.

### Tests

```bash
npm test
```

176 tests cover typesetting, the mouth detector, the breath counter, the pacer, the book store, the hook installer, the session runner, the file browser, the request guard, and setup.

## How it reads you

| Signal | From the SDK | Used for |
|---|---|---|
| Mouth opening | `FACE_LANDMARKS`: the gap between the inner lips divided by face height, computed on the server | Pulling text. "Moving" means the spread of that number over 0.6 s passes a threshold, or the mouth is simply held a little open. |
| Facing the page | validation status (`kFaceNotForward`, `kNoFaceFound`) | The page waits while you look away |
| Breathing | `CHEST_BREATHING`, `ABDOMEN_BREATHING` traces | Drawn as the line at the bottom of the page, and counted. A breath is a drop from the recent peak of the trace |

Things measured while building it (one person, MacBook camera, normal desk posture):

- The SDK's own `talking` flag never fired during silent mouthing: 0 of 330 frames. The lip gap from landmarks did: the detector reported "moving" on 100% of frames while mouthing, 13% while reading with a closed mouth, 0% at rest.
- Landmarks arrive as whole pixels and the face is about 330 pixels tall, so the detector can tell whether the mouth moves, not how fast. That is why ink speed is a setting and not inferred.
- The camera needs about 20 seconds from start to first signal. The space bar works in the meantime.
- Requesting `BREATHING_RATE` (or `PULSE_RATE`) made the SDK send that value to a Presage LLM service at about the 60 second mark and return an "Insight" text, without being asked. With only landmarks and the two breathing traces requested, 165 seconds produced none. Quiet Lectern requests only those and warns in the server log if an Insight ever arrives.

## Consent and data handling

![The sheet shown before the camera turns on](docs/consent.png)

- **Consent.** The first time you open a book, a sheet explains what the camera is used for. The camera starts only after you press "Turn on the camera". "Read without the camera" is always there, and "camera and data" on the shelf reopens the sheet.
- **When the camera is on.** Only while a book is open and there is something left to read. It stops 45 seconds after the last chapter is finished, 90 seconds after you return to the shelf, and on its own after 10 minutes without a reading page.
- **What is read.** Face landmarks, reduced on your machine to one number (how open the mouth is), and the chest breathing trace. Landmark arrays never reach the browser.
- **Microphone.** Off unless you press the dictation button in the reply box (Quiet Lectern app only). While it is on, macOS turns speech into text on this Mac (on-device recognition is required; if it is not available, dictation refuses to start). Audio is not stored and not sent anywhere. Reading never listens: Quiet Lectern does not check what you say, only that your mouth moved.
- **Not stored.** Video, landmarks and the breathing trace are never written to disk.
- **Stored.** `data/library.json` on your Mac: the chapters received from your sessions, your reading position, and per-chapter counts (passages pulled by mouth and by hand, breaths, minutes, whether you replied before finishing). "records" on the shelf shows them; "Delete all books and records" and "remove from shelf" delete them.
- **SDK telemetry.** Off (`enableTelemetry: false`). The SDK still contacts Presage servers to check the API key and usage credits. Breathing rate and pulse are not requested, for the reason given above.
- **AI services.** Quiet Lectern calls none and summarizes nothing. The text you read comes from your own Claude Code sessions. A reply sent from a book goes through Claude Code to Anthropic exactly as it would from your terminal.
- **Tool permissions.** Quiet Lectern approves nothing on its own. Tool calls follow your Claude Code permission settings; when Claude Code would ask, the question is shown in the book and waits for you.
- **Sharing.** Nothing is shared. The server listens on 127.0.0.1 only, refuses other Host names, and refuses requests from other web sites, so a page open in your browser cannot make it start or continue a session or probe your files. Programs running on your own Mac (Claude Code hooks, curl) can still talk to it. The page itself may load nothing from outside this server.
- **Not a health tool.** Quiet Lectern is a reading aid. It does not measure attention, health or anything about you beyond "the mouth moved" and "a breath happened".

## Limits

- One person's measurements. Thresholds are settings because faces, cameras and lighting differ.
- It is a pacing rail, not a proctor. Wiggling your lips without reading works, and that is fine.
- Reading with a closed mouth still triggered the detector on 13% of frames in the test recording, so a passage can occasionally start by itself.
- The mouth detector has not been tested with masks, beards, strong backlight or external cameras.
- Sessions are only seen from the moment Quiet Lectern is running. Earlier history is not imported.
- Do not continue the same session from the terminal and from a book at the same time.
- A session continued from a book runs with your own Claude Code permission settings. Only the final answer of each turn becomes a chapter; the steps in between are shown as a one-line activity while it works.
- A session started in a folder loads that folder's own Claude Code settings, including its hooks, as Claude Code does. Start books only in folders you trust.
- The server has to be started by hand (`npm start`). Restarting it stops any session a book is running; that book is marked interrupted and can be sent again.

## Layout

```
server.js               HTTP routes, Server-Sent Events
lib/sensing.js          SmartSpectra SDK wrapper: mouth opening and chest trace only
lib/library.js          books and chapters, fed by hook events
lib/agent.js            continue a session from a book (Claude Agent SDK)
lib/install-hooks.js    add or remove the four hooks
lib/fsbrowse.js         read-only file browser confined to one folder
lib/guard.js            which requests the local server accepts
lib/setup.js            setup status, saving the key, connecting the hooks
lib/service.js          start at login (macOS LaunchAgent)
lib/app-install.js      an app icon that starts and opens Quiet Lectern
public/signals.js       the live signals panel
public/core/            pure logic shared by the page and the tests
  typeset.js            markdown to reading items
  mouth.js              is the mouth moving
  breath.js             count breaths on the chest trace
  pacer.js              when the next word, sentence or table appears
public/reader.js        the page
public/shelf.js         the shelf
public/files.js         the file tree and the open-file view
macos/QuietLectern.swift  the Mac app: a window of its own around the page, notifications, dictation
demo/                   throwaway projects and a second shelf for filming a demo
docs/                   pictures for this page
test/                   node --test
```

## Credits

- [Presage SmartSpectra SDK](https://github.com/Presage-Security/SmartSpectra) for camera sensing
- [marked](https://github.com/markedjs/marked) and [DOMPurify](https://github.com/cure53/DOMPurify) for typesetting AI output safely
- [Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk) for continuing a session from a book
- Built with Claude Code

MIT license.
