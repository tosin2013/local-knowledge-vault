# Students and exam prep

**Who this is for:** you're learning from textbooks, course PDFs or your own notes, maybe with an
exam date coming up, and you want practice rather than just re-reading.

**In about 10 minutes you'll have:** a book in Vault, a cited answer about it, your first
recall-first **Study** attempt, a few notes on a **Review** schedule, and a way to turn a practice
test's wrong answers into notes.

## 1. Install

Download Vault for your computer from the
[Releases page](https://github.com/tosin2013/local-knowledge-vault/releases) and open it. The
[README](../../README.md#download) covers the macOS "can't verify the app" message and the Linux
packages.

## 2. Set up a model

Vault needs an AI model to write answers. Search works without one.

- **Free and private (recommended):** install [Ollama](https://ollama.com), then run
  `ollama pull qwen3:8b` in a terminal. It's about 5 GB. Open Vault and the chip at the top should
  read **Local · Ollama · qwen3:8b**. If it doesn't, Vault shows a card titled **Vault runs on
  local models** with the same command and a **Re-check** button.
- **Older or low-memory laptop:** click **Use a cloud model instead** on that card and follow
  [Quickest setup with a cloud model](cloud-quickstart.md). Your questions and the matching note
  passages then go to that provider.

Very small models (under about 3B parameters) follow the "cite your notes" rules less reliably.
Vault shows a hint if it detects one.

## 3. Your first session

1. **Bring in a book.** In the left column click **Import book / PDF** and pick an `.epub` or
   `.pdf`. Vault makes one note per chapter (EPUB) or per few pages (PDF), all in a project named
   after the book. Covers and Project Gutenberg licence pages are skipped.
2. **Ask about it.** Make sure the toggle at the top says **Ask**. Click **Customize**, set
   **Project** to the book, and type a question in the box at the bottom, for example
   `What are the main causes of …?` Press Enter.
3. **Check the answer.** Each point ends with a number like **[1]**. The chips under the answer
   list the chapters it used. Click one to read that chapter beside your chat.
4. **Test yourself first.** Click **Study** in the toggle at the top (**Ask · Find · Study**), then
   the **Quiz me on…** tab.
   - Type a **Question** and click **Get answer from my notes**. Vault fetches the answer but
     keeps it hidden.
   - Write what you remember in **Your recall**, or click **I don't know**.
   - Move the **How confident are you?** slider, then click **Reveal answer**.
   - Under **How did you do?** pick **Missed**, **Partial** or **Got it**. Optionally fill in
     **Explain it in your own words**, then click **Save attempt**.

   Once you've saved attempts, a calibration line at the top compares how sure you felt with how
   you actually did.
5. **Run a study session.** In **Study**, pick your project on **Home** and click **Study this project**
   (or open the **Study session** tab and, under **Add notes to Study**, search for a topic and click
   **Add to review**; a note that already has cards says **Already in Study**). Optionally set the
   project's exam date. Click **Start session**: each card asks one question written from a section of
   your note. Type your answer from memory (or click **I don't know**), set **How sure are you?**, then
   click **Reveal answer** to see the answer, the quote from your note and a link to it. Grade yourself
   **Missed**, **Partly** or **Got it**; missed cards come back at the end of the session. The summary
   shows your accuracy, how your confidence matched it, the cards you were sure of but missed, the notes
   to revisit and when the next cards are due. Click **Ask** in the toggle to return.

   Lists get special cards. A note that is mostly `AES - Advanced Encryption Standard` lines, a port table
   or `Term: definition` lines becomes two-way cards, with no model: "What does AES stand for?" and later
   "What is the acronym for Advanced Encryption Standard?", or "Port 443 → ?" and "HTTPS uses which port?".
   Untick **Two-way cards for lists (acronyms, ports, terms)** on **Home** to get ordinary questions instead.
   Editing the list keeps the schedules of lines you didn't change.
6. **Learn from a practice test.** In **Study**, open the **Import practice test** tab, pick the
   project, and paste your results into **Paste practice-test results** (or click **Open file…** for a
   PDF, TXT or CSV with a text layer). Plain text works:

   ```text
   1. What is the capital of France? ✓
   Your answer: Paris

   2. What is 2 + 2? ✗
   Your answer: 5
   Correct answer: 4
   Explanation: 2 + 2 = 4.
   ```

   CSV with `question,answer,correct` columns works too (optional `correct answer` and `explanation`
   columns), as do common exam-site exports ("Question 3 of 50 … Incorrect"). Vault splits the items into
   **Missed** and **Got right** and suggests a **Test name**; set the **Date taken** and click **Add to
   Study**. Each missed question becomes a Study card right away, using the test's own question and
   answer, and comes up first in your next session. Tick **Also add the ones I got right** to review those
   too, later. An answer sheet with only letters ("Q3: B (correct: D)") asks you to type each question's
   text first. Vault keeps the test (never your wrong answers) as one note marked **Practice test**;
   **Study this project** skips practice tests and exam papers, so they don't become note cards.

   When a missed question matches one of your notes, its card links to that note. Otherwise Vault writes a
   short corrective **AI draft**; the card cites it once you confirm the draft in your own words. **Suggest
   fixes** (optional) asks the model for a better corrective note grounded in your notes; **Save as draft
   note** links it to the question's card.

### Study out loud (optional)

Voice is off by default. Turn on **Voice study** in **Settings → AI providers → Voice**. To answer
out loud, Vault needs Ollama's speech-to-text model: click **Download lfm3-audio** there, or run
`ollama pull lfm3-audio`. Spoken replies use Ollama's `phonon` voices when it's installed (Ollama
currently runs `phonon` on Apple Silicon Macs) and your computer's built-in voices otherwise. Pick
one under **Voice** and click **Test voice**.

No Ollama? Add another OpenAI-compatible provider that serves speech (for example a Whisper server) in
**Settings → AI providers**, pick it as the **Listening provider**, and choose its **Speech-to-text model**
(such as `whisper-small`). If it has no speech model, replies use your computer's voices, or pick
another **Speaking provider** that has one (for example a Kokoro server on your computer) and choose
its **Speech model**. Your recordings go to the listening provider, and Vault's replies to the
speaking provider. To run Kokoro on your computer with Docker or Podman, see
[Voice: speech servers](../providers.md#voice-speech-servers).

- **Study → Talk it through:** click **Start talking** and talk about your notes. Ask Vault to
  explain something, then answer its check questions. A two-second pause ends your turn, and you can talk over
  Vault or click **Interrupt** to cut it off. Turn off **Hands-free** to hold a button while you
  talk instead. Each reply cites your notes on screen, and when your notes don't cover something,
  Vault says so. Say **quiz me** to get Study cards: answer from memory, say **hint** if you're
  stuck, say how sure you are, then hear the answer from your note and say **got it**, **partly**
  or **missed**. Those grades go into spaced review like typed ones.
- **Teach mode:** in **Talk it through**, click **Teach me** with a project picked, click **Teach me
  this** on an open note, or click **Paste notes to learn** and save the text as a note. You can
  also say or type **teach me**. Vault goes through the notes a concept at a time: an explanation,
  the example from your note when it has one, then a quick check. Say **slower**, **give me an example**, **hint**,
  **skip** or **go back** whenever you like, or use the buttons. Lessons use only your notes. At
  the end, click **Add to Study** to make the cards for concepts you missed due for review.
- **Study session:** hold the mic button to speak your answer into the box, and use **Hint** for
  step-by-step hints.
- **Snap:** the microphone needs one command: `sudo snap connect local-knowledge-vault:audio-record`.
  On macOS, allow Vault to use the microphone when asked.

## 4. What to expect

- **Cited answers** you can check against the chapter they came from.
- **Honest gaps:** if the book doesn't cover your question, Vault says "I couldn't find that in
  your notes" or that the notes don't cover it. That's the right answer, not an error.
- **AI drafts stay drafts.** Notes written by the model (from **Import practice test** or
  **Save as note**) carry an **AI draft** label and rank below your own notes. Open one, click **Edit**, and
  either change it and **Save**, or write one line in **In your own words** and click
  **Confirm draft**. Putting it in your own words is part of the learning.

## 5. Tips and limits

- **Use the book's words.** Search is keyword-based, not meaning-based, so questions that reuse
  terms from the text find the right chapters.
- **Study and Review look at all your notes.** With several books loaded, include a word from the
  one you mean.
- **Scanned PDFs don't work yet.** Vault reads the PDF's text layer. Pages without one (photos of
  pages) are skipped, with no OCR.
- **Long chapters:** only the start of each matching note (about 1,200 characters) goes to the
  model, so very long chapters can give partial answers. Ask narrower questions.
- **A study-style personality:** in **Customize → Personality**, **Socratic coach** asks a
  clarifying question before answering. With **Advanced** switched on, the **Personalities** button
  lets you make your own from the **Study guide** template, which turns notes into Q&A.
- Whether Study mode and spaced review help *you* learn is still a hypothesis. The
  [learning and retention study](../local-knowledge-vault-study-effects-on-learning.md) explains
  the research behind them and how it will be measured.

## Next steps

- [Readers and note-takers](readers.md): add articles with **Add from URL** and write your own
  notes.
- [Learning from video](video.md): turn lecture recordings or YouTube videos into notes you can
  ask about.
- [PLUGINS.md](../../PLUGINS.md#study-tab-not-an-add-on): more detail on the Study tab's three
  sections.
