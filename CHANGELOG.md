# Changelog

All notable changes to Vault. Versions match the `vX.Y.Z` tags on the
[Releases page](https://github.com/tosin2013/local-knowledge-vault/releases); the release workflow
uses the matching section below as the release notes.

## [Unreleased]

### Added

- **AWS Knowledge** is a one-click documentation server in **Plugins → MCP connections**, next to Context7 and Red Hat Documentation. No sign-in. (#475)
- **Check** on each server card in MCP connections shows whether the server answers, how long it took and when it was checked, and the card's status updates to match. It never opens a sign-in page. Connection problems are in plain words, such as "Can't find docs.example.com. Check the address." The last result stays on the card while Vault runs, and a check that gets no answer within 15 seconds closes its connection. Built-in documentation servers are listed under their own heading. A connected server's tools show a one-sentence description. An address that isn't valid is explained inside the Add dialog. (#475)

### Fixed

- Doc search reads results that a server nests one level down, as AWS Knowledge does, so they show as separate titled results. (#475)

## [0.8.0] — Search the docs and hands-on labs

Prepare for hands-on certification exams such as CKA, RHCSA or EX280. Search official documentation
when your notes don't have the answer and save what you need as a note, then practise on your own
system with labs made from your notes. Every answer and every lab step still cites a note or says
it isn't in your notes.

Known limits: this version was tested by hand on macOS (Apple Silicon). The Linux packages and
the Windows installer are built and packaged by CI.

### Added
- **Search the docs.** When your notes don't have the answer, search an official documentation server and save what you need as a note. The next answer cites it like any other note. Context7 and Red Hat Documentation are one click away in **Plugins → MCP connections**, and other servers can be added by URL. Doc search is off until you turn it on for a server, only read-only tools are used, and you can ask for a specific product version, for example the one your exam uses. See [Search the docs](docs/docs-search.md). (#463)
- **Hands-on labs** (Study → Labs), for exams taken on a live system such as CKA, RHCSA or EX280. Vault makes a short scenario from a project's notes: tasks with hints, a check command for each, hidden solution steps and a time budget. Every solution step cites the note it came from or says **Not in your notes**, with a doc search one click away. Enter your exam's product and version from the official exam page; doc searches from a lab start with that version, and steps from docs for another version are marked. You do the tasks on your own practice system and paste what the check prints: Vault never runs commands. Missed tasks come back in Study as due cards. Paste the exam's public objectives to see which have a lab and which have notes, and make a lab for a gap in one click. After you change the exam version, Labs lists the labs and saved doc pages made for another version. See [Hands-on labs](docs/labs.md). (#464)
- **Suggest a lab**: not sure what to practise? Labs suggests up to three things with the reason for each, such as an exam objective with no lab whose notes are Shaky, a lab with tasks you couldn't do (first in the week before the exam), or "save documentation first" for an objective your notes don't cover. Suggestions come from fixed rules over your own data, not a model. (#469)

### Changed
- The old per-note review schedule, kept as a backup since card scheduling arrived in 0.4.0, is removed from your vault on launch once every row in it has a card. If any row doesn't, the backup is kept and the count is logged. (#289)

## [0.7.0] — Talk it through

Talk with Vault about your notes, by voice or typing, in Study and in Ask. Replies are spoken as they
are written, and every answer still cites your notes or says it doesn't know.

Known limits: very quiet speech may not be heard (#437). This version was tested by hand on macOS
(Apple Silicon). The Linux packages (AppImage, `.deb`, `.rpm`, snap) and the Windows installer are
built and packaged by CI, but have not been tested by hand on this version.

### Study
- **Exam readiness** on Study home, for the picked project: notes are grouped into Strong, Shaky and Not studied from your existing reviews (grades, lapses, confident-but-wrong answers), the exam date, and notes you have not studied yet. Each note lists the evidence; Vault never says "you're ready" or predicts a score. **Work on weak spots** starts a Study session on the shaky and not-studied notes first, including cards that are not due yet. (#420)
- **Voice study** (off by default; Settings → AI providers → Voice): **Talk it through**, a new Study section, is a spoken conversation about your notes. Replies come from the same grounded chat as Ask, with sources on screen, and are read aloud in short sentences. One press starts hands-free mode, where a pause ends your turn and talking interrupts Vault; push-to-talk is an option, and typing always works. Say "quiz me" for Study cards inside the conversation: Vault asks first, gives hints in steps, reads the cited answer after you try, and your spoken grade feeds spaced review. Study sessions get a hold-to-answer mic, stepped hints and read-aloud, and Ask gets a mic button. Speech uses Ollama's OpenAI-compatible audio routes (`lfm3-audio` to listen, `phonon` voices to speak), or your computer's voices when `phonon` isn't installed. Any OpenAI-compatible provider with those routes works too: pick its speech-to-text and speech models in Settings → Voice. The snap asks for the `audio-record` plug. (#413)
- **Teach mode** in Talk it through, by voice or typing: Vault turns a project or a note into a few short concepts and goes through them in order. For each one you get a plain explanation, the example from your note when it has one, and a quick check question. Say "slower", "give me an example", "hint", "skip" or "go back" at any time. A wrong answer gets a hint first; if it's still off, Vault says what you got right, points out the mix-up, explains it again from your note and asks a follow-up. Lessons use only your notes. Start one with **Teach me** (with a project picked), **Teach me this** on an open note, or **Paste notes to learn**, which saves the text as a note first so the lesson can cite it. At the end, Vault offers to make the Study cards for the notes behind concepts you missed due now. (#418)
- **Talk it through starts speaking sooner**: the reply now shows and is read aloud while the model is still writing it, starting at the first finished sentence, instead of after the whole reply is ready. Sources and the "I couldn't find that in your notes" check still come from the finished reply, which replaces the preview, and citation ids are never read out. Ollama and OpenAI-compatible providers (LM Studio, OpenAI, Groq and the rest) stream; others speak once the reply is done, as before. Talking or Stop silences the rest of the reply. (#414)
- **Local Piper voice** (optional, Windows and Linux, including the snap): Settings → Voice can download a natural voice that runs on your computer, for when the speech provider can't speak (for example `phonon` isn't installed or your computer can't run it). Nothing downloads until you press the button; the download is checked against pinned checksums. Spoken replies then try the provider's voice, then Piper, then your computer's own voices, and you can pick Piper directly in the Voice list. The offered voices (LJ Speech, medium or high quality) come from a public-domain dataset; Piper itself is MIT-licensed. Not offered on macOS yet. (#415)
- **Explain it back**: explain a note in your own words, by voice or typing, and Vault tells you what you covered, what's missing and anything that's off. The feedback uses only that note and cites it. In Talk it through, say "explain it back" (or press the button) after a reply, and Vault asks you to explain the note that reply cited. In a Study session, **Explain it back** appears once the answer is shown. With no AI model, Vault checks which of the note's sentences you mentioned and says it can't judge what's wrong. Teach mode's check questions are unchanged: they test one concept at a time, while Explain it back asks for the whole idea in your own words. (#416)
- **Hands-free conversations stop on their own less often** (Talk it through and Ask): the 30-second wait for you starts after Vault finishes speaking, a pause of 2 seconds (was 1.2) ends your turn, and a speech-to-text error is shown while Vault keeps listening. It stops after 3 of those in a row and says why. Only a short lead-in before you speak is sent to speech-to-text. (#437)

### Ask
- **Talk it through** is a clearly labeled button in the Ask composer, always visible even when Voice is off. One press starts a continuous hands-free conversation in the current chat, using the same project filters, with replies and citations in the same thread. It keeps listening and answering until you press **End conversation** or say "stop". While it runs, Ask shows whether it is listening, thinking or speaking, and talking interrupts a spoken reply. If Voice is not set up yet, the button explains how and opens Settings → AI providers → Voice, or lets you turn Voice on from Ask. The hold-to-dictate mic is still there. (#426)

### Fixed
- **Voice with providers other than Ollama** (for example a Whisper server): Settings → Voice now has **Speech-to-text model** and **Speech model** fields for them, suggested from the provider's model list, and picking a provider picks a likely model (say `whisper-small`). Before, Vault always asked for `lfm3-audio` and `phonon`, so these providers failed at the first recording while Settings said "ready". Settings now says "not ready" and names what the provider offers, and spoken replies go straight to your computer's voices when the provider has no speech model. (#453)
- **Listening and speaking can use different providers** (Settings → Voice): a **Listening provider** with its speech-to-text model, and a **Speaking provider** (default: the same one) with its speech model. For example, a Whisper server hears you while a Kokoro server on your computer speaks. Each gets its own cloud warning, and the Voice list shows the speaking server's voices when it lists them (Kokoro's 72, labeled by accent and gender). Saved settings keep using one provider for both. [Voice: speech servers](docs/providers.md#voice-speech-servers) explains running Kokoro with Docker or Podman. (#455)
- **Custom providers at a public address are no longer marked local.** The Custom (OpenAI-compatible) preset assumed a server on your computer, so a gateway on the internet showed no cloud warning in Voice and no cloud badge on answers. Addresses on your computer or your own network (`localhost`, `.local`, `192.168.…`, `10.…` and similar) stay local. Providers saved by an earlier version are corrected when Vault loads them. (#453)
- **Blank window at startup** (seen on macOS after the keychain prompt): Vault now tries again when its page doesn't load or stays empty, and reloads it once if the page's process dies. If that doesn't work, it shows an error with **Try again** instead of a blank window. (#439)

### Platform
- **Electron 45.6.0** (was 45.5.0 in 0.7.0-rc.1). (#448)
- **Security:** `cross-spawn` updated to 7.1.2, fixing Windows-only command and argument injection advisories in a library Vault ships but doesn't call. (#450)

## [0.6.0] — Study a video

Media chat becomes a place to study a lecture, not just ask about it: mark moments, get quizzed
before you're told, and write your own study guide while Vault checks it against the transcript.

### Media chat
- **Video bookmarks**: press **B** to save the playhead, then label and tag it, see it as a tick on the timeline, jump back, ask about it, summarize them all, or turn them into Study cards. (#334)
- **Exam tutor voice**: a built-in Media voice that asks first, gives hints in steps, and shows the cited answer only after you've tried. (#364)
- **Notes while watching**: start a study guide or research notes beside the player (fullscreen too). You write at checkpoints (chapter boundaries or every N minutes) and Vault checks your entry against the transcript and cites it. (#365)

### Install
- **Snap Store**: Vault is on the Snap Store (`sudo snap install local-knowledge-vault`); the snap updates itself through the store. YouTube import is coming soon to the snap; for now use the AppImage, .deb or .rpm to import YouTube videos. (#400)

### Study
- Study home, session start and the session summary load only the cards a session shows, and count the queue without loading every card body. (#296)
- Imported books no longer get cards for their table of contents, and a section the model finds nothing to study in is skipped and taken out of the queue, instead of becoming an "explain the main idea" prompt. A short book merged into one note is still studied. (found testing 0.6.0-rc.1, #386)
- A session that asks fewer cards than are due says so, and the "Enrolling notes" banner clears when enrolling is done. (#385)
- Fill-the-gap cards no longer blank a chapter heading that PDF text runs into the first sentence. (#387)

### Import
- PDF books: contents pages are left out, each chapter or numbered section starts its own note, and a contents line is never used as a note title. A chapter printed under a "Contents" heading is kept. (#386, #393, #394)

### Ask
- A question's last word now counts in search: "What is PARA?" searched for "para?" and never matched. (#383, #388)
- **New chat** keeps the selected Profile instead of switching to "Custom". (#384)

### UI
- Moved to MUI 9. Switches are announced as switches to screen readers. (#372)
- At 1280×800 the notes list keeps room for several notes, and the local **Model** label no longer overlaps "Auto-pick". (#373, #374)

### Platform
- Electron 45. (#358)
- The update check understands release candidates: a `0.6.0-rc.N` install is offered `0.6.0`. In the snap, Settings → Updates says the Snap Store handles updates and makes no request. (#396, #397)

### Docs
- README "Study a video" section and video guide screenshots for bookmarks, Exam tutor and the study guide. (#268)
- README leads with Local Knowledge Vault and adds Snap Store install. (#400)

### Tests
- The Study queue performance check times the fastest of several runs, so it no longer flakes on busy CI runners. (#395)

## [0.5.0] — Media chat you can study with

Media chat goes from a preview to a real study tool. Local videos (file + captions) and YouTube
lectures now seek reliably, fullscreen keeps the same player, sessions persist across visits, and
answers are grounded in the moment you're watching — not a timestamped full-library search.

### Media chat
- **Local videos seek** — the `lkvmedia://` handler serves HTTP range requests (206 + `Content-Range`), so citation seek, scrubbing and resume work on long files instead of snapping back to 0:00. (#326)
- **Fullscreen doesn't restart the player** — the player mounts once and fullscreen is a CSS overlay on the same subtree, so the YouTube player stays bound and playback continues. (#327)
- **Citations work in fullscreen** — a citation click shows the passage inside fullscreen instead of opening a hidden drawer, and Esc keeps working. (#328)
- **Sessions persist** — the open video, chat history, playhead and voice are remembered across visits, tab switches and restarts; one video keeps one continuing session (a "New chat" button starts fresh). (#329)
- **The playhead tracks pauses and scrubs** — "Ask about this moment" and "Save this moment" use the player's real position, and the near-playhead count settles after a seek. (#330)
- **"Save this moment" reads in order** — the transcript passage is saved chronologically with readable `[1:44:20]` timestamps and no machine-metadata lines. (#331)
- **Follow playhead scopes retrieval** — answers are grounded in the notes around the current moment, over a configurable window (±30 s / ±45 s / ±1 m / ±3 m). (#161)
- **The ingest panel collapses** once a video is loaded, so the player, its controls and the composer fit a laptop screen. (#332)
- **Answers and the cited passage render Markdown**, matching Ask and Study. (#353)

### Study
- Practice-test questions can be asked as multiple-choice, and wrong picks are remembered. (#324)

### Docs
- Retaken README screenshots, a new social preview, and guides that describe `[1]` citations. (#323)

## [0.4.0] — Study for exams, faster big vaults

Vault becomes a study tool: a top-level **Study** tab turns your notes into spaced, exam-aware
practice, and large vaults stay responsive. This release also completes the v0.4.0 test milestone
(renderer tests and 80% coverage) and most of v0.4.1 (performance).

### Study tab and exam prep
- **Study tab** next to Ask and Find (Ask → Find → Study); Study, Review and Test to notes moved out of add-ons. (#269)
- **Exam dates per project** and a Study home with per-project stats, coverage and "Study this project". (#283, #284)
- **Card-level scheduling** instead of per-note, with exam-aware spacing, a daily new-card budget and missed-first order; edits rebuild only the changed sections. (#282, #285, #287)
- **Study sessions**: attempt first, then reveal, rate your confidence, and get a session summary with calibration. (#288, #228)
- **Practice tests**: import a practice test into Study and enrol it automatically; turn results into grounded corrective notes. (#290, #224)
- **Two-way (reverse) cards** for acronym, port and term lists, e.g. CompTIA A+ acronyms. (#291)
- Spaced review for notes (SM-2 style), sample questions drawn across the whole scope, and an own-words step before an AI draft becomes a note. (#227, #278, #226)
- Structured output is guarded against reasoning-model token budgets; rate-limit (429) errors are reported as such instead of "AI offline". (#307, #281)

### Imports
- **Books**: import EPUB and text-layer PDFs as checkable notes; PDF import strips repeated headers, adds section titles and rejoins sentences split across pages. (#223, #279, #280)
- **Every import asks which project it files into.** (#313, closes #276)
- Long notes are chunked for retrieval. (#258)

### Performance
- Imports, book parsing and enrollment run in a **background job worker** instead of the main thread, so the app no longer freezes during a 2,000-note import (2.9 s) or a 5k-note enrollment (3.6 s). (#312)
- SQLite tuning and indexes on the hot item queries: listing all items 292.6 ms → **55.2 ms (5.3×)**, `listProjects` 24.4 → 0.5 ms, `countItems` 22.3 → 0.1 ms on a large vault. (#311)
- The notes list is windowed (bounded DOM: 350 notes render 100 rows in under 2,000 nodes), rail queries are debounced, and typing no longer re-renders the rail. (#309, #310, #308)
- Stopped an idle re-render/re-fetch loop at startup. (#306)

### Providers and app
- Cloud answers are flagged, with an **Auto (local-only)** mode; Ollama Cloud sends the API key and has a preset. (#200, #256)
- Single-instance lock, real bridge version, and a notice when a newer release exists. (#201)
- Personalities: more templates, preview, JSON export/import. (#222)
- Honest "not in your notes" answers are no longer flagged as uncited. (#243)

### Fixes
- The job worker is emitted in dev and packaged builds, so imports and enrollment work in installed apps. (#316, #314)
- Chat recovers when you send into a session that was deleted. (#317, #315)
- Review: the due card no longer collapses when the view overflows. (#277)

### Project
- Renderer test suite and an 80% main-process coverage gate in CI (v0.4.0 milestone). (#206)
- Node 22 requirement declared (`engines`, `.nvmrc`); contributor on-ramp (code of conduct, templates). (#245, #232)
- Release workflow checks the tag against `package.json`, tests before building, and smoke-tests the packaged job worker. (#319)

### Known issues
- Windows and macOS builds are unsigned; see the README for the SmartScreen and Gatekeeper steps.
- Study home and session start can still take 1–3 s on a 5,000-note vault (#296, v0.4.1).

## [0.3.0] — Answer quality & robustness

See the [v0.3.0 release](https://github.com/tosin2013/local-knowledge-vault/releases/tag/v0.3.0).

## [0.2.0] — Security follow-ups

See the [v0.2.0 release](https://github.com/tosin2013/local-knowledge-vault/releases/tag/v0.2.0).

## [0.1.0] — First release

See the [v0.1.0 release](https://github.com/tosin2013/local-knowledge-vault/releases/tag/v0.1.0).
