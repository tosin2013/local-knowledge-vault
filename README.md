# Local Knowledge Vault

[![Latest release](https://img.shields.io/github/v/release/tosin2013/local-knowledge-vault)](https://github.com/tosin2013/local-knowledge-vault/releases/latest)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Snap Store](https://snapcraft.io/local-knowledge-vault/badge.svg)](https://snapcraft.io/local-knowledge-vault)
[![codecov](https://codecov.io/gh/tosin2013/local-knowledge-vault/graph/badge.svg)](https://app.codecov.io/gh/tosin2013/local-knowledge-vault)

**Chat with your notes on your own computer. Every answer cites the note it came from, or says it doesn't know.**

Local Knowledge Vault (Vault for short; not related to HashiCorp Vault) is a desktop app for macOS, Windows and Linux. Your notes stay in a
local SQLite database. Answers come from a local model by default (Ollama or LM Studio, detected
automatically), and you can add a cloud provider or a shareable plugin in a few clicks.

<p align="center">
  <img src="docs/media/vault-ask-citation.png" alt="Asked how photosynthesis and cellular respiration are connected, Vault answers in two bullets ending in numbered citations [1] and [2], with matching chips for the notes photosynthesis - quick notes and Cellular respiration" width="860">
  <br>
  <sub>Each point cites the note it came from, and the numbered chips open those notes. (Demo biology notes; shot with a cloud provider, Groq <code>openai/gpt-oss-20b</code>. New installs use a local model first.)</sub>
</p>

## What's new in v0.8.0

**Prepare for hands-on certification exams** such as CKA, RHCSA or OpenShift EX280:

- **Search the docs:** when your notes don't have the answer, search Context7, Red Hat
  Documentation, AWS Knowledge or another documentation server for your exam's product version, and save what you
  need as a note that later answers cite. See [Search the docs](docs/docs-search.md).
- **Hands-on labs:** Study → Labs makes a timed lab from your notes. Every solution step cites a
  note or says "Not in your notes". You do the tasks on your own system and paste what the check
  prints; Vault never runs commands. Missed tasks come back in Study.
- **Exam objectives and Suggest a lab:** paste the exam's public objectives to see which have a lab,
  and let Vault suggest what to practise next, with the reason. See [Hands-on labs](docs/labs.md).

**v0.7.0 added voice study:** talk through your notes in Study and Ask, with Teach mode, Explain it
back and exam readiness. Full list: [CHANGELOG.md](CHANGELOG.md).

## Who it's for

- **Students** studying for an exam from their own notes: [students guide](docs/getting-started/students.md)
- **Certification candidates** preparing for hands-on exams: [hands-on labs](docs/labs.md)
- **Readers** who import books and want cited answers: [readers guide](docs/getting-started/readers.md)
- **Obsidian users** who want to ask across a vault: [Obsidian guide](docs/getting-started/obsidian.md)
- **Local-AI and privacy folks** who want everything on their machine: [local and private guide](docs/getting-started/local-and-private.md)
- **Video learners** studying lectures and talks: [video guide](docs/getting-started/video.md)

## Screenshots

<p>
  <img src="docs/media/vault-nasa-media-chat.png" alt="Media chat with a NASA Moon video: the player with bookmark ticks on the timeline, a Bookmarks panel, and a grounded answer about why Apollo 11 landed in the Sea of Tranquility with timestamped citations" width="420">
  <img src="docs/media/vault-nasa-media-fullscreen-bookmarks.png" alt="Media chat fullscreen: video, bookmarks tagged Exam, Review and Confused, and a cited answer beside the player" width="420">
</p>
<p>
  <img src="docs/media/vault-nasa-study-card-answer.png" alt="Study session card: why we only see one face of the Moon, the learner's answer at 50% confidence, the revealed answer quoting the transcript, Open video at 0:01:47, and Missed / Partly / Got it grading" width="420">
  <img src="docs/media/vault-nasa-ask-cited-answer.png" alt="Ask: what did the Apollo reflectors reveal about the Moon, answered with two numbered citations to bookmarks in the video's transcript" width="420">
</p>

<sub>Video: NASA JPL, "What's Up: July 2019" (public domain, <a href="https://images.nasa.gov/details/JPL-20190701-WHATSUf-0001-Whats_Up_July_2019">images.nasa.gov</a>). Shown as user content; no NASA endorsement implied. Answers in these shots come from a scripted local test model built only from the video's NASA captions.</sub>

## Download

Installers are on the
**[Releases page](https://github.com/tosin2013/local-knowledge-vault/releases)**: `.dmg`/`.zip`
for macOS (Intel and Apple silicon), an NSIS `.exe` for Windows, and `.AppImage`/`.deb`/`.rpm`/`.snap`
for Linux. You can also [build from source](#build-from-source).

**Linux:** on Ubuntu/Debian run `sudo apt install ./local-knowledge-vault_*_amd64.deb`; on Fedora run
`sudo dnf install ./local-knowledge-vault-*.x86_64.rpm`.

**Snap Store:** install from the **[Snap Store](https://snapcraft.io/local-knowledge-vault)** with
`sudo snap install local-knowledge-vault`; the snap updates itself through the store. In the snap,
**Media chat** works today with local video/audio files and their captions. YouTube import is coming
soon to the snap; for now use the AppImage, `.deb` or `.rpm` to import YouTube videos.

**macOS: the app is not notarized yet.** The first time you open it, macOS says it can't verify
the app. Click **Done**, then go to **System Settings → Privacy & Security**, click **Open Anyway**
and confirm. You only need to do this once. On macOS 14 and earlier, right-click (or Control-click)
**Vault.app** → **Open** → **Open** also works.

If macOS says Vault "is damaged and can't be opened", remove the download quarantine flag and open
it again: `xattr -dr com.apple.quarantine /Applications/Vault.app`.

**Windows: the installer is not code-signed yet.** SmartScreen may say "Windows protected your PC".
Click **More info**, then **Run anyway**. You only need to do this once per version.

What changed in each version: **[CHANGELOG.md](CHANGELOG.md)**.

## Quick start (local first)

New to Vault? The **[getting-started guides](docs/getting-started/README.md)** walk through a first
session for students, readers, Obsidian users, local-AI and privacy fans, people learning from
video, and anyone who just wants a cloud key. The short version:

1. Install [Ollama](https://ollama.com) or [LM Studio](https://lmstudio.ai).
2. Pull the recommended model:
   ```bash
   ollama pull qwen3:8b
   ```
   (about 5 GB; `llama3.1:8b` also works. In LM Studio, search for "Qwen3 8B" and load it.)
3. Open Vault. The header chip should read **`Local · Ollama · qwen3:8b`**. If no model is
   running, Vault shows a setup card with the command above and a **Re-check** button.
4. Add notes: **New note**, paste a link into **Add from URL**, or use **Import Markdown** or
   **Import book / PDF**. First launch also seeds a self-documenting **Vault guide** project so you
   can try it straight away.
5. Open **Ask** and ask a question. Click a numbered citation such as **[1]** to open the source note.

Prefer a cloud model? Click the AI chip → **Add provider**, pick a preset, paste your key, press
**Test connection**, then **Save**.

## Why Vault

- **Answers you can check.** Answers cite the notes they came from as numbered citations, **[1]**,
  **[2]**, with a matching list of sources. Citations to notes that weren't retrieved are dropped
  before you see them, and when your notes don't cover a question, Vault says so. An answer that
  cites none of your notes gets a **No notes cited** chip; an honest "not in your notes" doesn't.
- **Local by default.** Notes live in SQLite on your machine. With Ollama or LM Studio, your notes
  and questions stay on your computer (the only other request is an update check you can turn off;
  see [Privacy](#privacy)). Search works with no model and no network at all.
- **Any model you like.** Local models first, or OpenAI, Anthropic, Gemini, OpenRouter, Mistral,
  DeepSeek, Together, Groq, xAI, or any OpenAI-compatible URL.
- **Plugins you can share safely.** A plugin is a `plugin.json` folder or zip. It adds presets,
  voices and prompt packs, and it cannot run code.
- **Low ceremony.** Ask is the home screen. Simple mode hides the knobs; Advanced shows them.

## Features

### Ask with citations

Vault searches your notes, sends the matching passages to the model with fixed grounding rules,
and shows each citation as a number in the answer with a matching source chip below it. Clicking
either opens the note in a side peek, so your chat stays where it is. Answers can use simple
formatting (headings, lists, bold). If search finds nothing, you get "I couldn't find that in your notes" without a
model call. Chats are saved as sessions, and **Export citation pack** writes the thread, the cited
notes and a manifest to a folder or zip that you can hand to another LLM or a colleague.

When the notes search finds don't answer the question, the model is told to say so rather than
guess. That honest answer has no citations and no warning chip:

<img src="docs/media/vault-honest-idk.png" alt="Asked who won the 2018 FIFA World Cup, a vault of biology and CompTIA A+ notes answers: I couldn't find that in your notes. No citations and no warning chip." width="720">

### Find

<img src="docs/media/vault-find.png" alt="Find tab: searching mitochondria ATP lists four biology notes with highlighted matches" width="720">

**Find** is plain search over your notes, with no model involved: matching notes, their project and
group, and the highlighted passage. Click one to open it.

### Study for exams

The toggle at the top reads **Ask · Find · Study**. **Study** turns a project's notes into spaced,
exam-aware practice.

<img src="docs/media/vault-study-home.png" alt="Study home for the CompTIA A+ project: exam Nov 23, 39 days to go, 4 cards due, 146 cards from 8 of 8 notes, and Study this project / Start session buttons" width="720">

- **Study home and sessions.** Set an exam date per project; each card asks one question from your
  notes. Answer from memory, rate your confidence, reveal the answer with a quote and a link to the
  note, then grade yourself. Cards come back on a spaced schedule anchored to your exam date.
- **Quiz me on…** Write what you remember first, then see the grounded, cited answer as feedback.
- **Two-way list cards** for acronym lists, port tables and definitions, made with no model.
- **Import practice test.** Each missed question becomes a Study card, linked to the note that
  covers it or to an AI draft you confirm in your own words.
- **Talk it through** (voice, off by default): a spoken conversation about your notes, with Teach
  mode, Explain it back and a quiz by voice. Replies cite your notes like Ask.
- **Exam readiness** groups a project's notes into Strong, Shaky and Not studied, from your reviews.
- **Hands-on labs** for live-system exams (CKA, RHCSA, EX280): timed tasks from your notes, cited
  solution steps, checks you run yourself, exam objectives coverage and **Suggest a lab**. See
  [Hands-on labs](docs/labs.md).

The [students guide](docs/getting-started/students.md) walks through each screen.

<img src="docs/media/vault-study-session.png" alt="Study session card: What does AES stand for? The learner answered Advanced Encryption Standard at 80% confidence; the revealed answer quotes the A+ acronym list note, with Missed / Partly / Got it grading" width="720">

### Study a video

**Media chat** has three study tools that follow the same rule as Study: you answer or write from
memory first, then Vault checks what you wrote against the transcript and cites it. These tools are
built on learning research, but whether they help you learn more is still a hypothesis for Vault
(see [the study research notes](docs/local-knowledge-vault-study-effects-on-learning.md)).

- **Bookmarks.** Press **B** to mark a moment, tag it Review, Confused or Exam, and see it as a tick
  on the timeline. Ask about it, summarize your bookmarks, or turn them into Study cards that reopen
  the video at that time.
- **Exam tutor.** A voice that quizzes you before it tells you anything. You answer and rate your
  confidence. Then it reveals the cited answer and a timestamp to rewatch. Hints come one step at a
  time.
- **Study guide and research notes.** You write the notes. At chapter checkpoints (or every few
  minutes) Vault pauses and asks what you understood. It then shows what you covered, what to
  rewatch for, and anything the transcript doesn't support. Quotes must match the transcript
  exactly, and anything Vault drafts stays an AI draft until you rewrite it in your own words.

<img src="docs/media/vault-media-bookmarks.png" alt="Media chat with a lecture video: bookmark ticks on the timeline under the player and a Bookmarks panel listing Convoy effect (Review), Priority aging (Exam) and CFS vruntime, lost here (Confused), each with its time and transcript line" width="720">

<p>
  <img src="docs/media/vault-media-tutor-question.png" alt="Exam tutor, question 1 of 2 from a bookmark at 1:15:15: What does the instructor say about DNS? An empty answer box with Submit answer, I don't know, Hint (1 of 3) and Just show me. No answer is shown yet" width="360">
  <img src="docs/media/vault-media-tutor-reveal.png" alt="Exam tutor after answering with high confidence: graded Got it, the cited answer with a quote from the CompTIA A+ transcript at 1:14:25, a Rewatch 1:14:25 button, the days left until the exam, and a Why is that? One sentence. prompt" width="360">
</p>

<p>
  <img src="docs/media/vault-media-study-guide-check.png" alt="Study guide checkpoint for 0:00 to 1:03 of MIT 6.100L Lecture 1: the learner's own summary, then You covered (with a 0:16 timestamp), You missed, rewatch for (a question at 0:57 with a checkbox), and Not supported: Python was invented at MIT in 1975, with citations to the transcript" width="360">
  <img src="docs/media/vault-media-research-notes.png" alt="Research notes for MIT 6.100L Lecture 1: a claim and evidence marked Transcript supports this with citations, a personal take, an open question, and a quote copied exactly from the transcript at 5:00" width="360">
</p>

The [video guide](docs/getting-started/video.md#5-study-a-video) walks through all three.

### Local model setup that explains itself

<img src="docs/media/providers-first-run.png" alt="First-run card recommending ollama pull qwen3:8b" width="720">

With no model running, the first-run card recommends `qwen3:8b` and offers **Re-check** or
**Use a cloud model instead**. If you are running a very small model (under ~3B parameters),
Vault suggests a bigger one, because small models follow citation rules less reliably.

### Add your own provider

<img src="docs/media/providers-add-dialog.png" alt="Add provider dialog with presets, masked API key, Fetch models and Test connection" width="720">

Pick a preset or any OpenAI-compatible URL and test it before saving
([docs/providers.md](docs/providers.md)). Keys are write-only in the UI. They are stored encrypted with the
operating system's keychain where one is available; otherwise (for example Linux without a keyring)
they are saved as owner-only files, and AI providers tells you so.

### Declarative plugins

<img src="docs/media/providers-manage-plugins.png" alt="Add-ons screen with two installed plugin.json packs" width="720">

**Plugins → Add-ons…** installs a folder or `.zip` and shows what each pack contributes before you
accept it. See [Plugins](#plugins).

### More

- **Media chat.** Paste a YouTube URL (needs [`yt-dlp`](https://github.com/yt-dlp/yt-dlp)) or open a
  local video/audio file with `.srt`/`.vtt` captions. Clicking a citation seeks the player to that
  moment. Media voices change the speaking style but keep the same grounding rules. Setup:
  [video guide](docs/getting-started/video.md).
- **Personalities and profiles** for Ask, plus note groups (Projects / Areas / Resources /
  Archives) and filters. A personality changes tone and format only; the grounding and citation
  rules always apply. See [docs/personalities.md](docs/personalities.md).
- **Import** from a URL, a Markdown/Obsidian folder, or an EPUB/PDF book (one note per chapter or
  section). Each import asks which project to file it into. See the
  [readers](docs/getting-started/readers.md) and [Obsidian](docs/getting-started/obsidian.md) guides.
- **AI drafts stay drafts.** Notes written by the model (for example from Import practice test) are saved as
  **AI draft** and rank below your own notes in search. To confirm one, edit it or write a one-line
  summary in your own words.
- **Trash.** Deleted notes go to Trash first, where you can restore them or empty it.
- **MCP client.** **Plugins → MCP connections → Connect Notion** signs in to Notion's hosted MCP
  server (`https://mcp.notion.com/mcp`) with OAuth and lists its tools. You can also add other
  Streamable HTTP MCP servers. Documentation servers (Context7, Red Hat Documentation, AWS Knowledge) can be
  searched from chat, and results saved as notes: see [Search the docs](docs/docs-search.md).
- **Obsidian bridge.** A local HTTP API on `127.0.0.1:8765`, protected by a bearer token, plus a
  scaffold Obsidian plugin ([`bridges/obsidian-vault/`](bridges/obsidian-vault/)) that inserts a cited
  answer into your note. See [docs/bridges.md](docs/bridges.md).
- **Simple and Advanced modes**, light and dark themes.

Retrieval is local keyword search (SQLite FTS5 with BM25 ranking). Long notes are split into
passages so a match points at the right section. There are no embeddings, so questions that reuse
the words in your notes work best.

## Bring any model

| Preset | Default model | Key |
|---|---|---|
| Ollama (local) | auto-picks an installed model | none |
| LM Studio (local) | the loaded model | none |
| OpenAI | `gpt-4o-mini` | required |
| Anthropic | `claude-haiku-4-5` | required |
| Google Gemini | `gemini-3.8-flash` | required |
| OpenRouter | `openrouter/auto` (`openrouter/free` for free models) | required |
| Mistral | `mistral-small-latest` | required |
| DeepSeek | `deepseek-flash` | required |
| Together | `meta-llama/Llama-3.3-70B-Instruct-Turbo` | required |
| Groq | `openai/gpt-oss-20b` | required |
| xAI | `grok-4.3` | required |
| Custom | any OpenAI-compatible server (vLLM, llama.cpp server, LocalAI, Jan, gateways) | optional |

In **Auto (local first)** mode Vault tries Ollama, then LM Studio, then other local servers, then
enabled cloud providers that have a key, and marks an answer from a cloud provider as
"Cloud fallback". **Auto — local only** never uses a cloud provider. A disabled cloud provider is
never called. Model defaults
change often, so use **Fetch models** to pick from the provider's live list. Details, key storage
and environment variables: **[docs/providers.md](docs/providers.md)**.

<img src="docs/media/providers-list.png" alt="AI providers panel: local section (Ollama, LM Studio) and cloud section, used only when enabled" width="720">

## Plugins

A plugin is a folder with a `plugin.json` (plus optional Markdown and image files). It can add
provider presets, voices, quick-ask prompt packs and MCP server presets. It cannot run code, and
it cannot ship API keys or custom headers.

```json
{
  "schemaVersion": 1,
  "id": "study-buddy",
  "name": "Study buddy",
  "version": "1.0.0",
  "contributes": {
    "personas": [
      { "name": "Study buddy", "prompt": "Explain simply, then ask one quiz question from my notes." }
    ],
    "promptPacks": [
      { "name": "Revision", "prompts": ["Quiz me: ask 3 questions I should be able to answer from these notes."] }
    ]
  }
}
```

Install it from **Plugins → Add-ons… → Install folder…** (or **Install .zip…**). (`personas` is the
`plugin.json` key for what the app calls voices and personalities.) Full
reference: **[docs/plugins-authoring.md](docs/plugins-authoring.md)**. Examples:
[`examples/plugins/`](examples/plugins/). Built-in panels are documented in
[PLUGINS.md](PLUGINS.md).

## How it compares

|  | Vault | Obsidian + AI community plugins | Notion AI | AnythingLLM |
|---|---|---|---|---|
| Where your notes live | SQLite on your computer | Markdown files on your device | Notion's cloud workspace | On your computer (desktop) or your own server |
| AI | Built in: grounded Ask over your notes | Through community plugins; behavior varies by plugin | Built in (Business/Enterprise plans; limited trial on Free/Plus) | Built in: chat with documents, agents |
| Models | Local first (Ollama, LM Studio), or add a cloud provider | Depends on the plugin | Models Notion offers, via its model picker | Local on-device models, with model selection |
| Best at | Cited answers from personal notes and video captions, one user | Flexible linked notes, thousands of plugins, sync and publish | Team docs, databases and collaboration | A broad local AI workspace, including multi-user self-hosting |

Where Vault is weaker today: no semantic (embedding) search, single user, no mobile app, no sync,
and a much smaller plugin ecosystem. Obsidian and Vault can work together through the bridge.

## Privacy

Your data lives in Vault's user-data folder:

| OS | Folder |
|---|---|
| macOS | `~/Library/Application Support/local-knowledge-vault` |
| Windows | `%APPDATA%\local-knowledge-vault` |
| Linux | `~/.config/local-knowledge-vault` |

It holds the notes database (`lkv.sqlite`), provider settings (`lkv-providers.json`), API keys
(`lkv-keys/`), the bridge token and plugins (`plugins/`). Keys and tokens are encrypted with the OS
keychain via Electron `safeStorage` where available, and older plaintext ones are encrypted the next
time Vault starts. Without a keychain (for example Linux with no keyring) they stay owner-only
files, and AI providers shows a notice. Set `LKV_USER_DATA_DIR` to use another folder.

What leaves your machine:

- **With a local model: none of your notes or questions.** Health checks only ping local servers.
- **Update check:** on launch, installed builds make one request to GitHub for the latest release
  version and show a notice if a newer one exists. It sends nothing about you or your notes, and
  nothing is downloaded. Turn it off in **Settings → Updates**.
- **With a cloud provider you enabled:** your question, the matching note passages and recent chat
  turns go to that provider only. Cloud providers are not contacted until you ask something.
- **Add from URL** fetches the page you give it. Vault asks the active model to auto-tag it, so if
  that is a cloud provider it receives an excerpt of the page.
- **Media chat** contacts YouTube (through `yt-dlp` and the embedded player) only for YouTube media.
- **Notion** is contacted only if you connect it under MCP connections.
- **Documentation servers** (Context7, Red Hat Documentation, AWS Knowledge, or any you add) receive your search
  words only when you search them, and only after you turn on doc search for that server.
- The Obsidian bridge listens on `127.0.0.1` only and requires a per-install bearer token (shown
  in **AI providers → Vault Bridge**). Do not expose or port-forward that port.

## Build from source

Requires **Node.js 22.22.2 or newer** (the dependency tree — `electron@44`, `better-sqlite3@13`,
`jsdom@30` — needs Node 22; run `nvm use` to pick up the pinned version). `better-sqlite3` is a
native module compiled for your Node during install; on Linux you need `python3`, `make` and `g++`
(e.g. `sudo apt install build-essential python3`).

```bash
git clone https://github.com/tosin2013/local-knowledge-vault.git
cd local-knowledge-vault
npm install          # also rebuilds better-sqlite3 for Electron
npm run dev          # Electron + Vite with hot reload
```

Checks (no GUI needed):

```bash
npm run typecheck
npm run test:ci             # every Electron-side smoke suite in scripts/ (what CI runs)
npm run test:renderer       # React UI tests (Vitest + jsdom, tests/renderer/)
npm run test:mvp            # one suite on its own: database, search, citation validation
```

Installers:

```bash
npm run dist:mac     # dmg + zip (on macOS)
npm run dist:win     # NSIS installer (on Windows)
npm run dist:linux   # AppImage + deb + rpm + snap (on Linux)
```

More (layout, IPC API, environment variables, all test scripts):
**[docs/development.md](docs/development.md)**. Releases: [docs/release.md](docs/release.md).

## Roadmap

- **Vault as an MCP server**, so AI agents can use your notes as cited memory.
- **Signed and notarized macOS builds.**
- **Code plugins** later, behind a permission model. Plugins stay declarative for now.

## Ways to help

New here? The smallest, most self-contained places to start:

- **[Good first issues](https://github.com/tosin2013/local-knowledge-vault/labels/good%20first%20issue)** —
  bounded docs and tooling tasks, each with a clear "done" bar. The study tooling (de-identified log
  export, pre-registration templates) lives here.
- **[Help wanted](https://github.com/tosin2013/local-knowledge-vault/labels/help%20wanted)** — larger,
  still well-scoped.
- **Help measure whether this works.** Vault now has recall-first Study mode, spaced review and a
  calibration strip, but no learning data yet. The [learning & retention
  study](docs/local-knowledge-vault-study-effects-on-learning.md) is the pre-registered plan (#218).
- Read [CONTRIBUTING.md](CONTRIBUTING.md) for branch naming and the checks CI runs.

Vault is maintained by one person, so a small, focused pull request that follows `CONTRIBUTING.md` is
the fastest way to get a change merged.

## Contributing

Issues and pull requests are welcome. Please include your OS, the model or provider you used, and
steps to reproduce. Before opening a PR, run `npm run typecheck` and the relevant `npm run test:*`
scripts. For plugin ideas, start with a `plugin.json` pack; see
[docs/plugins-authoring.md](docs/plugins-authoring.md).

## License

Vault is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for attributions.

Built by Tosin Akinosho ([@tosin2013](https://github.com/tosin2013)).
