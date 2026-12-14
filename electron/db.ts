/**
 * SQLite schema, migrations, CRUD for Local Knowledge Vault.
 * Uses better-sqlite3 + FTS5 with content sync triggers.
 */
import Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import { stripUncitedLabel } from './answer-flags'
import type {
  ChatMessage,
  ChatMode,
  ChatProfile,
  ChatRole,
  ChatSession,
  CreateChatProfileInput,
  CreateItemInput,
  CreatePromptInput,
  CreateSessionInput,
  Item,
  ItemFilters,
  MediaStateInput,
  MediaStateRow,
  Prompt,
  ProjectResult,
  ProjectSummary,
  ProjectSettings,
  UpdateChatProfilePatch,
  UpdateItemPatch,
  UpdatePromptPatch,
} from './types'
import { splitIntoChunks } from './chunking'
import { hashText } from './text-hash'

let db: Database.Database | null = null

export function getDb(): Database.Database {
  if (!db) throw new Error('Database not initialized. Call initDb first.')
  return db
}

export function initDb(dbPath: string): Database.Database {
  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  // Long jobs run in a worker thread with their own connection (#298); a busy
  // timeout turns rare writer collisions into a short wait instead of
  // SQLITE_BUSY errors.
  db.pragma('busy_timeout = 5000')
  // Hot-query tuning (#299): the library defaults are a 2 MB page cache and no
  // memory mapping, so every rail refresh paged a vault that reaches ~150 MB
  // at 5k notes through a tiny cache. 64 MB of page cache plus 256 MB of
  // memory-mapped reads keeps lists, counts and search off the disk.
  db.pragma('cache_size = -65536') // 64 MB (negative = KiB)
  db.pragma('mmap_size = 268435456') // 256 MB
  db.pragma('temp_store = MEMORY') // sorts/groups for the rail never hit disk
  // Was this vault created before the seeded flag existed? An existing vault
  // must never get sample notes re-injected on launch (#41).
  const alreadyExisting = tableExists(db, 'items')
  migrate(db)
  seedGuideNotes(db, alreadyExisting)
  seedPromptsIfEmpty(db)
  ensureFriendlyGroundedHelper(db)
  return db
}

export function closeDb(): void {
  if (db) {
    // PRAGMA optimize runs ANALYZE on tables where the planner would benefit —
    // cheap on close, keeps the #299 indexes well-statistics'd as the vault grows.
    db.pragma('optimize')
    db.close()
    db = null
  }
}

/**
 * Versioned migrations driven by `PRAGMA user_version` (#41). `migrateV1` is
 * the original schema; every statement is an idempotent `CREATE IF NOT EXISTS`,
 * so it is safe to run against a fresh file or a pre-versioned v0.2 vault.
 * Future schema changes append `migrateV2`, `migrateV3`, … and bump
 * `SCHEMA_VERSION` rather than editing v1 in place.
 */
export const SCHEMA_VERSION = 18

function migrate(database: Database.Database): void {
  const version = Number(database.pragma('user_version', { simple: true }))
  if (version < 1) {
    migrateV1(database)
  }
  if (version < 2) {
    migrateV2(database)
  }
  if (version < 3) {
    migrateV3(database)
  }
  if (version < 4) {
    migrateV4(database)
  }
  if (version < 5) {
    migrateV5(database)
  }
  if (version < 6) {
    migrateV6(database)
    // Backfill chunks for notes that predate the chunk table (one-time).
    backfillChunks(database)
  }
  if (version < 7) {
    migrateV7(database)
  }
  if (version < 8) {
    migrateV8(database)
  }
  if (version < 9) {
    migrateV9(database)
  }
  if (version < 10) {
    migrateV10(database)
  }
  if (version < 11) {
    migrateV11(database)
  }
  if (version < 12) {
    migrateV12(database)
  }
  if (version < 13) {
    migrateV13(database)
  }
  if (version < 14) {
    migrateV14(database)
  }
  if (version < 15) {
    migrateV15(database)
  }
  if (version < 16) {
    migrateV16(database)
  }
  if (version < 17) {
    migrateV17(database)
  }
  if (version < 18) {
    // v18 (#464): the exam's public objectives, pasted by the user, one per line.
    addColumnIfMissing(database, 'project_settings', 'exam_objectives', 'TEXT')
  }
  database.pragma(`user_version = ${SCHEMA_VERSION}`)
  // Only a vault that already had card scheduling when it was opened (v8+):
  // one migrated in this launch keeps its backup for at least one more (#289).
  if (version >= 8) dropMigratedLegacySchedule(database)
}

/**
 * Drop `review_schedule_legacy`, the per-note schedule kept as a backup when
 * card scheduling arrived (v8, #264), once every row in it has a card (#289).
 * A row whose note has no card means the migration didn't finish for it, so the
 * table is kept and the count logged; the check runs again on the next launch.
 * Returns what happened, for tests.
 */
export function dropMigratedLegacySchedule(database: Database.Database): 'absent' | 'dropped' | 'kept' {
  const exists = database.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'review_schedule_legacy'`).get()
  if (!exists) return 'absent'
  const row = database
    .prepare(
      `SELECT COUNT(*) AS c FROM review_schedule_legacy l
       WHERE NOT EXISTS (SELECT 1 FROM study_cards c WHERE c.item_id = l.item_id)`
    )
    .get() as { c: number }
  const unmigrated = Number(row.c)
  if (unmigrated > 0) {
    console.warn(`[db] keeping review_schedule_legacy: ${unmigrated} row(s) have no card schedule (#289)`)
    return 'kept'
  }
  database.exec('DROP TABLE IF EXISTS review_schedule_legacy')
  return 'dropped'
}

/**
 * v17 (#464): hands-on labs. Additive only.
 *
 * - `project_settings.exam_product` / `exam_version`: what the exam runs on
 *   (e.g. "OpenShift", "4.21"), entered from the exam page; doc searches from a
 *   lab default to them.
 * - `labs`: a generated lab's tasks, steps, checks and progress as JSON, linked
 *   to the readable `lab` note (deleted with it).
 */
function migrateV17(database: Database.Database): void {
  addColumnIfMissing(database, 'project_settings', 'exam_product', 'TEXT')
  addColumnIfMissing(database, 'project_settings', 'exam_version', 'TEXT')
  database.exec(`
    CREATE TABLE IF NOT EXISTS labs (
      id TEXT PRIMARY KEY,
      item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_labs_item ON labs(item_id);
  `)
}

/**
 * v16 (#365): study guides and research notes built while watching. Additive
 * only: three new tables.
 *
 * - `media_chapters`: a video's chapters (from yt-dlp metadata at ingest), so
 *   guide checkpoints can fall on chapter boundaries.
 * - `media_guides`: one guide per video and mode ('study' | 'research'), linked
 *   to the project note it writes ("Study guide: <title>"), with the
 *   per-video checkpoint settings (every N minutes, off, snoozed until) and the
 *   last checkpoint reached.
 * - `media_guide_entries`: the guide's content, one row per piece the learner
 *   adds (a checkpoint summary, a key term, a claim, a quote …) or Vault
 *   drafts on request (`ai_draft` = 1 until rewritten or confirmed). Gaps from
 *   a summary check are kept as prompts with their timestamp; `bookmark_id` is
 *   the bookmark-card link that "Make cards from guide" uses, so it never makes
 *   a second card for the same entry.
 */
function migrateV16(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS media_chapters (
      video_key TEXT NOT NULL,
      start_sec REAL NOT NULL,
      end_sec REAL NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (video_key, start_sec)
    );
    CREATE TABLE IF NOT EXISTS media_guides (
      id TEXT PRIMARY KEY,
      video_key TEXT NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN ('study','research')),
      project TEXT NOT NULL DEFAULT '',
      video_title TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'local',
      item_id TEXT REFERENCES items(id) ON DELETE SET NULL,
      checkpoint_min INTEGER NOT NULL DEFAULT 10,
      checkpoints_off INTEGER NOT NULL DEFAULT 0,
      snoozed_until_sec REAL,
      last_checkpoint_sec REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (video_key, mode)
    );
    CREATE INDEX IF NOT EXISTS idx_media_guides_project ON media_guides(project);
    CREATE TABLE IF NOT EXISTS media_guide_entries (
      id TEXT PRIMARY KEY,
      guide_id TEXT NOT NULL REFERENCES media_guides(id) ON DELETE CASCADE,
      section TEXT NOT NULL,
      start_sec REAL,
      end_sec REAL,
      term TEXT,
      text TEXT NOT NULL DEFAULT '',
      ai_draft INTEGER NOT NULL DEFAULT 0,
      draft_text TEXT,
      confirmed_at TEXT,
      check_json TEXT,
      item_ref TEXT,
      bookmark_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_media_guide_entries_guide ON media_guide_entries(guide_id, section, start_sec);
  `)
}

/**
 * v15 (#364): Exam tutor questions in Media chat. Additive only: one new table.
 *
 * Each row is one tutor question for a transcript window (or a bookmark). The
 * answer key, hint, key term and supporting quote stay here in the main
 * process until the learner has attempted the question (or said "I don't
 * know") and picked a confidence; only then is the answer revealed. The
 * attempt, confidence (low / medium / high), grade (missed / partial / got —
 * Study's vocabulary), why-sentence check and any Confused bookmark made from
 * a miss are kept for later study-log export (#218 / #230) and the study guide's
 * "Review these" section (#365).
 */
function migrateV15(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS media_tutor_questions (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL,
      video_key TEXT NOT NULL,
      project TEXT NOT NULL DEFAULT '',
      center_sec REAL NOT NULL,
      window_sec REAL NOT NULL,
      bookmark_id TEXT,
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      hint TEXT NOT NULL DEFAULT '',
      key_term TEXT NOT NULL DEFAULT '',
      quote TEXT NOT NULL DEFAULT '',
      rewatch_sec REAL NOT NULL,
      source_ids TEXT NOT NULL DEFAULT '[]',
      objective TEXT,
      objective_item_id TEXT,
      kind TEXT NOT NULL DEFAULT 'generated',
      model TEXT,
      hints_used INTEGER NOT NULL DEFAULT 0,
      attempt TEXT,
      dont_know INTEGER NOT NULL DEFAULT 0,
      just_shown INTEGER NOT NULL DEFAULT 0,
      confidence TEXT,
      grade TEXT,
      feedback TEXT,
      why TEXT,
      why_verdict TEXT,
      practice_bookmark_id TEXT,
      created_at TEXT NOT NULL,
      revealed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_media_tutor_video ON media_tutor_questions(video_key, created_at);
    CREATE INDEX IF NOT EXISTS idx_media_tutor_project ON media_tutor_questions(project);
  `)
}

/**
 * v14 (#334): Media chat bookmarks. Additive only: two new tables, nothing
 * existing is touched.
 *
 * - `media_bookmarks`: one marker on a video, keyed by the same stable video
 *   key as `media_state` (YouTube URL or local file path), so bookmarks
 *   survive leaving Media chat and restarting the app. `project` follows
 *   project renames; `label` and `tag` (Review / Confused / Exam / custom)
 *   are optional.
 * - `media_bookmark_cards`: the Study card made from a bookmark ("Make cards
 *   from bookmarks"), one per bookmark, so running it again adds no
 *   duplicates and a card can link back to its moment. Deleting the card
 *   (or its note) drops the link; deleting the bookmark keeps the card and
 *   its review history.
 */
function migrateV14(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS media_bookmarks (
      id TEXT PRIMARY KEY,
      video_key TEXT NOT NULL,
      project TEXT NOT NULL DEFAULT '',
      video_title TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'local',
      position_sec REAL NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      tag TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_media_bookmarks_video ON media_bookmarks(video_key, position_sec);
    CREATE INDEX IF NOT EXISTS idx_media_bookmarks_project ON media_bookmarks(project);
    CREATE TABLE IF NOT EXISTS media_bookmark_cards (
      bookmark_id TEXT PRIMARY KEY REFERENCES media_bookmarks(id) ON DELETE CASCADE,
      card_id TEXT NOT NULL REFERENCES study_cards(id) ON DELETE CASCADE,
      item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_media_bookmark_cards_card ON media_bookmark_cards(card_id);
  `)
}

/**
 * v13 (#329): per-video Media chat state, so leaving and coming back restores
 * the conversation, voice, playhead and open video. One row per video, keyed by
 * a stable video key (YouTube URL or local file path — never the in-memory
 * `lkvmedia://` id, which changes per app run). `session_id` points at the
 * continuing chat session; `project` is refreshed on every save, so a project
 * rename heals on the next tick.
 */
function migrateV13(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS media_state (
      video_key TEXT PRIMARY KEY,
      project TEXT NOT NULL DEFAULT '',
      session_id TEXT,
      last_position_sec REAL NOT NULL DEFAULT 0,
      voice TEXT,
      follow_playhead INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );
  `)
}

/**
 * v12 (#324): multiple-choice practice-test questions. Additive only, so every
 * existing card, schedule and grade log row is kept as it is.
 *
 * - `study_cards.mc_options`: JSON `[{ key, text }]` (the test's own labels),
 *   `mc_answer`: the correct option's key, `mc_streak`: consecutive correct
 *   multiple-choice answers (2 or more = asked as free recall). Cards without
 *   options (every card before v12) stay free recall; an imported card gains
 *   its options on re-import.
 * - `review_log.chosen_option`: the option key picked on that attempt.
 * - `project_settings.mc_mode`: "Ask multiple-choice questions as multiple
 *   choice", on (1) by default.
 */
function migrateV12(database: Database.Database): void {
  addColumnIfMissing(database, 'study_cards', 'mc_options', 'TEXT')
  addColumnIfMissing(database, 'study_cards', 'mc_answer', 'TEXT')
  addColumnIfMissing(database, 'study_cards', 'mc_streak', 'INTEGER NOT NULL DEFAULT 0')
  addColumnIfMissing(database, 'review_log', 'chosen_option', 'TEXT')
  addColumnIfMissing(database, 'project_settings', 'mc_mode', 'INTEGER NOT NULL DEFAULT 1')
}

/**
 * v11 (#299): indexes for the hot list/count/sort queries. `items` previously
 * had only `PRIMARY KEY(id)`, so the rail refresh (listProjects + countItems +
 * listTrashedItems on startup and after every save) scanned the whole table
 * and sorted through a temp b-tree. Both statements are idempotent.
 */
function migrateV11(database: Database.Database): void {
  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_items_status_updated ON items(status, updated_at);
    CREATE INDEX IF NOT EXISTS idx_items_project ON items(project, status);
  `)
}

/**
 * v3 (#216): per-note spaced-review scheduling. One row per enqueued note;
 * a missing row simply means "not in review". `due_at` is an ISO timestamp so
 * lexical comparison is chronological.
 */
function migrateV3(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS review_schedule (
      item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
      due_at TEXT NOT NULL,
      interval_days REAL NOT NULL DEFAULT 0,
      ease REAL NOT NULL DEFAULT 2.5,
      reps INTEGER NOT NULL DEFAULT 0,
      lapses INTEGER NOT NULL DEFAULT 0,
      last_grade TEXT,
      last_reviewed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_review_due ON review_schedule(due_at);
  `)
}

/**
 * v4 (#215): Study mode recall-before-reveal attempts. One row per attempt:
 * what the learner recalled, how confident they were, the grounded answer and
 * citations shown as feedback, and their self-grade.
 */
function migrateV4(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS study_attempts (
      id TEXT PRIMARY KEY,
      question TEXT NOT NULL,
      attempt TEXT NOT NULL DEFAULT '',
      confidence INTEGER NOT NULL DEFAULT 0,
      self_grade TEXT NOT NULL CHECK(self_grade IN ('missed','partial','got')),
      self_explanation TEXT,
      cited_ids TEXT NOT NULL DEFAULT '',
      answer TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_study_attempts_created ON study_attempts(created_at);
  `)
}

/**
 * v5 (#235): the "No notes cited" warning becomes per-message metadata instead
 * of text baked into `content`. Existing rows keep working: the column defaults
 * to 0, and rows that still carry the embedded label are cleaned on read.
 */
function migrateV5(database: Database.Database): void {
  const cols = database.prepare(`PRAGMA table_info(chat_messages)`).all() as { name: string }[]
  if (!cols.some((c) => c.name === 'uncited')) {
    database.exec(`ALTER TABLE chat_messages ADD COLUMN uncited INTEGER NOT NULL DEFAULT 0`)
  }
}

/**
 * v6 (#219): per-note retrieval chunks for long notes. Each note's body is
 * split into sentence-aware chunks, kept in sync on write and indexed by an
 * FTS5 table so search can match at section granularity.
 */
function migrateV6(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS note_chunks (
      id TEXT PRIMARY KEY,
      item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_note_chunks_item ON note_chunks(item_id, chunk_index);

    CREATE VIRTUAL TABLE IF NOT EXISTS note_chunks_fts USING fts5(
      body,
      tokenize='trigram',
      content='note_chunks',
      content_rowid='rowid'
    );

    CREATE TRIGGER IF NOT EXISTS note_chunks_ai AFTER INSERT ON note_chunks BEGIN
      INSERT INTO note_chunks_fts(rowid, body) VALUES (new.rowid, new.body);
    END;
    CREATE TRIGGER IF NOT EXISTS note_chunks_ad AFTER DELETE ON note_chunks BEGIN
      INSERT INTO note_chunks_fts(note_chunks_fts, rowid, body)
      VALUES ('delete', old.rowid, old.body);
    END;
    CREATE TRIGGER IF NOT EXISTS note_chunks_au AFTER UPDATE ON note_chunks BEGIN
      INSERT INTO note_chunks_fts(note_chunks_fts, rowid, body)
      VALUES ('delete', old.rowid, old.body);
      INSERT INTO note_chunks_fts(rowid, body) VALUES (new.rowid, new.body);
    END;
  `)
}

/**
 * v8 (#261): per-project settings. Projects are derived from `items.project`, so
 * there was nowhere to keep a setting such as the exam date. Rows are keyed by
 * the project name and follow renames, merges and deletes (see
 * `moveProjectSettings`). There is nothing to backfill: the old ReviewView
 * "Target exam date" was never persisted (it only anchored one grade).
 */
function migrateV8(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS project_settings (
      name TEXT PRIMARY KEY,
      exam_date TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `)
}

function addColumnIfMissing(database: Database.Database, table: string, column: string, decl: string): void {
  const cols = database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
  if (!cols.some((c) => c.name === column)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`)
}

/**
 * v9 (#263): the study session loop.
 *
 * - `study_cards` caches each card's generated question: `q_kind`
 *   (`generated`, `cloze`, `explain`, `test`, `pair`), `q_source_hash` (the hash
 *   of the section text it was written from, so an edit invalidates it),
 *   `q_model`, `q_at` and `q_note` (why a fallback was cached, e.g. the drop
 *   rule a generated card failed).
 * - `study_attempts` links each attempt to its card, note, session and SM-2
 *   grade, so a session summary and calibration can be computed per session.
 *
 * Additive only: existing cards, schedules and review history are untouched.
 */
function migrateV9(database: Database.Database): void {
  addColumnIfMissing(database, 'study_cards', 'q_kind', 'TEXT')
  addColumnIfMissing(database, 'study_cards', 'q_source_hash', 'TEXT')
  addColumnIfMissing(database, 'study_cards', 'q_model', 'TEXT')
  addColumnIfMissing(database, 'study_cards', 'q_at', 'TEXT')
  addColumnIfMissing(database, 'study_cards', 'q_note', 'TEXT')
  addColumnIfMissing(database, 'study_attempts', 'card_id', 'TEXT')
  addColumnIfMissing(database, 'study_attempts', 'item_id', 'TEXT')
  addColumnIfMissing(database, 'study_attempts', 'session_id', 'TEXT')
  addColumnIfMissing(database, 'study_attempts', 'grade', 'TEXT')
  database.exec('CREATE INDEX IF NOT EXISTS idx_study_attempts_session ON study_attempts(session_id)')
}

/**
 * v10 (#265): practice tests inside Study.
 *
 * - `study_cards.explanation`: the test's own explanation, shown on reveal.
 * - `study_cards.link_item_id`: the learner's note that covers a practice-test
 *   question (an existing note, or a corrective AI draft until it is confirmed).
 *   No foreign key: a deleted note just leaves the card unlinked.
 *
 * Additive only.
 */
function migrateV10(database: Database.Database): void {
  addColumnIfMissing(database, 'study_cards', 'explanation', 'TEXT')
  addColumnIfMissing(database, 'study_cards', 'link_item_id', 'TEXT')
}

/**
 * v7 (#259, card model): study cards. A card is the unit that is reviewed and
 * scheduled — a whole short note, one chunk of a long note, and later a
 * practice-test item (#265) or a reverse pair (#273). See
 * docs/adr/0004-study-cards.md.
 *
 * - `study_cards`: what is being studied. `item_id` always points at a note, so
 *   the card's project (and exam date) is the note's *current* project.
 *   `chunk_index` is NULL for a whole-note card. `question`/`answer`/`quote`
 *   stay NULL until generation (#263). `source_key` is unique and makes
 *   enrollment idempotent.
 * - `card_schedule`: the SM-2 state, one row per card (was `review_schedule`,
 *   one row per note).
 * - `review_log`: one row per grade, the review history that `review_schedule`
 *   never kept (it only had the last grade).
 *
 * Existing note-keyed `review_schedule` rows each become a whole-note card with
 * the same schedule, and the last grade becomes one `review_log` row marked
 * `migrated`. The old table is renamed `review_schedule_legacy` (kept as a
 * backup) when it had rows, and dropped when it was empty.
 */
function migrateV7(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS study_cards (
      id TEXT PRIMARY KEY,
      item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      chunk_index INTEGER,
      chunk_hash TEXT,
      note_hash TEXT,
      origin TEXT NOT NULL DEFAULT 'note' CHECK(origin IN ('note','practice-test','reverse')),
      question TEXT,
      answer TEXT,
      quote TEXT,
      source_test TEXT,
      source_test_date TEXT,
      source_key TEXT NOT NULL UNIQUE,
      priority INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','pending','suspended','retired')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_study_cards_item ON study_cards(item_id, chunk_index);

    CREATE TABLE IF NOT EXISTS card_schedule (
      card_id TEXT PRIMARY KEY REFERENCES study_cards(id) ON DELETE CASCADE,
      due_at TEXT NOT NULL,
      interval_days REAL NOT NULL DEFAULT 0,
      ease REAL NOT NULL DEFAULT 2.5,
      reps INTEGER NOT NULL DEFAULT 0,
      lapses INTEGER NOT NULL DEFAULT 0,
      last_grade TEXT,
      last_reviewed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_card_schedule_due ON card_schedule(due_at);

    CREATE TABLE IF NOT EXISTS review_log (
      id TEXT PRIMARY KEY,
      card_id TEXT NOT NULL REFERENCES study_cards(id) ON DELETE CASCADE,
      grade TEXT NOT NULL,
      reviewed_at TEXT NOT NULL,
      interval_days REAL,
      ease REAL,
      due_at TEXT,
      migrated INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_review_log_card ON review_log(card_id, reviewed_at);
    CREATE INDEX IF NOT EXISTS idx_review_log_time ON review_log(reviewed_at);
  `)

  if (!tableExists(database, 'review_schedule')) return
  const legacy = database
    .prepare(
      `SELECT rs.*, items.body AS body
       FROM review_schedule rs JOIN items ON items.id = rs.item_id`,
    )
    .all() as Array<Record<string, unknown>>
  const total = Number(
    (database.prepare('SELECT COUNT(*) AS c FROM review_schedule').get() as { c: number }).c,
  )
  if (total === 0) {
    database.exec('DROP TABLE review_schedule')
    return
  }
  const insertCard = database.prepare(
    `INSERT OR IGNORE INTO study_cards
       (id, item_id, chunk_index, chunk_hash, note_hash, origin, source_key, status, created_at, updated_at)
     VALUES (@id, @item_id, NULL, @hash, @hash, 'note', @source_key, 'active', @created_at, @updated_at)`,
  )
  const insertSchedule = database.prepare(
    `INSERT OR IGNORE INTO card_schedule
       (card_id, due_at, interval_days, ease, reps, lapses, last_grade, last_reviewed_at, created_at, updated_at)
     VALUES (@card_id, @due_at, @interval_days, @ease, @reps, @lapses, @last_grade, @last_reviewed_at, @created_at, @updated_at)`,
  )
  const insertLog = database.prepare(
    `INSERT INTO review_log (id, card_id, grade, reviewed_at, interval_days, ease, due_at, migrated)
     VALUES (@id, @card_id, @grade, @reviewed_at, @interval_days, @ease, @due_at, 1)`,
  )
  const run = database.transaction(() => {
    for (const row of legacy) {
      const cardId = newId('crd')
      const body = String(row.body ?? '')
      insertCard.run({
        id: cardId,
        item_id: String(row.item_id),
        hash: hashText(body),
        source_key: `note:${String(row.item_id)}`,
        created_at: String(row.created_at),
        updated_at: String(row.updated_at),
      })
      insertSchedule.run({
        card_id: cardId,
        due_at: String(row.due_at),
        interval_days: Number(row.interval_days ?? 0),
        ease: Number(row.ease ?? 2.5),
        reps: Number(row.reps ?? 0),
        lapses: Number(row.lapses ?? 0),
        last_grade: row.last_grade == null ? null : String(row.last_grade),
        last_reviewed_at: row.last_reviewed_at == null ? null : String(row.last_reviewed_at),
        created_at: String(row.created_at),
        updated_at: String(row.updated_at),
      })
      if (row.last_grade != null && row.last_reviewed_at != null) {
        insertLog.run({
          id: newId('rvl'),
          card_id: cardId,
          grade: String(row.last_grade),
          reviewed_at: String(row.last_reviewed_at),
          interval_days: Number(row.interval_days ?? 0),
          ease: Number(row.ease ?? 2.5),
          due_at: String(row.due_at),
        })
      }
    }
    database.exec('ALTER TABLE review_schedule RENAME TO review_schedule_legacy')
  })
  run()
}

/** Re-derive one note's chunks from its body (delete + reinsert). */
function syncItemChunks(database: Database.Database, itemId: string, body: string): void {
  database.prepare('DELETE FROM note_chunks WHERE item_id = ?').run(itemId)
  const chunks = splitIntoChunks(body)
  if (chunks.length === 0) return
  const ts = nowIso()
  const insert = database.prepare(
    `INSERT INTO note_chunks (id, item_id, chunk_index, body, created_at, updated_at)
     VALUES (@id, @item_id, @chunk_index, @body, @created_at, @updated_at)`,
  )
  chunks.forEach((chunk, i) => {
    insert.run({
      id: newId('chk'),
      item_id: itemId,
      chunk_index: i,
      body: chunk,
      created_at: ts,
      updated_at: ts,
    })
  })
}

/** One-time chunk backfill for notes that predate the chunk table (v6). */
function backfillChunks(database: Database.Database): void {
  const rows = database
    .prepare(`SELECT id, body FROM items WHERE body != '' AND status != 'trashed'`)
    .all() as Array<{ id: string; body: string }>
  for (const row of rows) {
    syncItemChunks(database, row.id, row.body)
  }
}

/** v2 (#45): record which provider wrote each assistant message. */
function migrateV2(database: Database.Database): void {
  const cols = database.prepare(`PRAGMA table_info(chat_messages)`).all() as { name: string }[]
  if (!cols.some((c) => c.name === 'provider_json')) {
    database.exec(`ALTER TABLE chat_messages ADD COLUMN provider_json TEXT`)
  }
}

function migrateV1(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      summary TEXT,
      body TEXT NOT NULL DEFAULT '',
      para TEXT NOT NULL CHECK(para IN ('projects','areas','resources','archives')),
      kind TEXT NOT NULL DEFAULT 'note',
      status TEXT NOT NULL DEFAULT 'active',
      project TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(
      title,
      summary,
      body,
      tokenize='trigram',
      content='items',
      content_rowid='rowid'
    );

    CREATE TRIGGER IF NOT EXISTS items_ai AFTER INSERT ON items BEGIN
      INSERT INTO items_fts(rowid, title, summary, body)
      VALUES (new.rowid, new.title, new.summary, new.body);
    END;

    CREATE TRIGGER IF NOT EXISTS items_ad AFTER DELETE ON items BEGIN
      INSERT INTO items_fts(items_fts, rowid, title, summary, body)
      VALUES ('delete', old.rowid, old.title, old.summary, old.body);
    END;

    CREATE TRIGGER IF NOT EXISTS items_au AFTER UPDATE ON items BEGIN
      INSERT INTO items_fts(items_fts, rowid, title, summary, body)
      VALUES ('delete', old.rowid, old.title, old.summary, old.body);
      INSERT INTO items_fts(rowid, title, summary, body)
      VALUES (new.rowid, new.title, new.summary, new.body);
    END;

    CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT 'New chat',
      mode TEXT NOT NULL DEFAULT 'grounded',
      filters_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK(role IN ('user','assistant','system')),
      content TEXT NOT NULL,
      citations_json TEXT,
      hits_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_messages_session
      ON chat_messages(session_id, created_at);

    CREATE TABLE IF NOT EXISTS prompts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      body TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_profiles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      prompt_id TEXT NOT NULL,
      project TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_profiles_name
      ON chat_profiles(name);

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
  ensureTrigramFts(database)
}

/** Project the self-documenting first-run guide notes are seeded into (#163). */
export const VAULT_GUIDE_PROJECT = 'Vault guide'

/** Key in the `meta` table recording that guide notes were already seeded (#41). */
// Legacy name kept so existing v0.2 vaults are never re-seeded on upgrade.
const GUIDE_NOTES_SEEDED_KEY = 'sample_notes_seeded'

/** Key in the `meta` table recording the ids of the seeded guide notes (#139). */
// Legacy name kept so the "Remove guide" ids survive an upgrade.
const GUIDE_NOTE_IDS_KEY = 'sample_note_ids'

/** Key recording which version of the guide content was seeded (#163). */
const GUIDE_VERSION_KEY = 'vault_guide_version'

/** Bump when the guide notes change so existing installs refresh them (#163). */
const GUIDE_VERSION = 2

function tableExists(database: Database.Database, name: string): boolean {
  const row = database
    .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(name)
  return !!row
}

function getMeta(database: Database.Database, key: string): string | null {
  const row = database.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row ? String(row.value) : null
}

function setMeta(database: Database.Database, key: string, value: string): void {
  database
    .prepare(
      `INSERT INTO meta (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
    .run(key, value)
}

/**
 * Older vaults created `items_fts` with the default unicode61 tokenizer, which
 * cannot segment CJK text (a whole run like "東京の天気" becomes one token, so
 * a substring such as "天気" misses). Rebuild it with the trigram tokenizer for
 * substring + CJK matching (#37). Idempotent: no-op when already trigram.
 */
function ensureTrigramFts(database: Database.Database): void {
  const row = database
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'items_fts'`)
    .get() as { sql?: string } | undefined
  if (row?.sql && /trigram/.test(row.sql)) return

  database.exec(`
    DROP TRIGGER IF EXISTS items_ai;
    DROP TRIGGER IF EXISTS items_ad;
    DROP TRIGGER IF EXISTS items_au;
    DROP TABLE IF EXISTS items_fts;
    CREATE VIRTUAL TABLE items_fts USING fts5(
      title,
      summary,
      body,
      tokenize='trigram',
      content='items',
      content_rowid='rowid'
    );
    CREATE TRIGGER items_ai AFTER INSERT ON items BEGIN
      INSERT INTO items_fts(rowid, title, summary, body)
      VALUES (new.rowid, new.title, new.summary, new.body);
    END;
    CREATE TRIGGER items_ad AFTER DELETE ON items BEGIN
      INSERT INTO items_fts(items_fts, rowid, title, summary, body)
      VALUES ('delete', old.rowid, old.title, old.summary, old.body);
    END;
    CREATE TRIGGER items_au AFTER UPDATE ON items BEGIN
      INSERT INTO items_fts(items_fts, rowid, title, summary, body)
      VALUES ('delete', old.rowid, old.title, old.summary, old.body);
      INSERT INTO items_fts(rowid, title, summary, body)
      VALUES (new.rowid, new.title, new.summary, new.body);
    END;
    INSERT INTO items_fts(items_fts) VALUES('rebuild');
  `)
}

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 16)}`
}

export function nowIso(): string {
  return new Date().toISOString()
}

function rowToItem(row: Record<string, unknown>): Item {
  return {
    id: String(row.id),
    title: String(row.title),
    summary: row.summary == null ? null : String(row.summary),
    body: String(row.body ?? ''),
    para: row.para as Item['para'],
    kind: String(row.kind),
    status: String(row.status),
    project: row.project == null ? null : String(row.project),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

function buildFilterClause(filters?: ItemFilters): { sql: string; params: unknown[] } {
  const clauses: string[] = []
  const params: unknown[] = []
  if (!filters) return { sql: '', params }

  if (filters.para) {
    clauses.push('para = ?')
    params.push(filters.para)
  }
  if (filters.kind) {
    clauses.push('kind = ?')
    params.push(filters.kind)
  }
  if (filters.status) {
    clauses.push('status = ?')
    params.push(filters.status)
  }
  if (filters.project && filters.project.trim()) {
    // Exact match (#127): a project filter must not leak "intro" into "intro (2)".
    clauses.push('project = ?')
    params.push(filters.project.trim())
  }

  if (clauses.length === 0) return { sql: '', params }
  return { sql: ' AND ' + clauses.join(' AND '), params }
}

export function listItems(filters?: ItemFilters): Item[] {
  const database = getDb()
  const { sql, params } = buildFilterClause(filters)
  const rows = database
    .prepare(`SELECT * FROM items WHERE status != 'trashed'${sql} ORDER BY updated_at DESC`)
    .all(...params) as Record<string, unknown>[]
  return rows.map(rowToItem)
}

/** Lightweight rows for list views. Bodies are loaded separately by items:get. */
export function listItemSummaries(filters?: ItemFilters, query?: string): Item[] {
  const database = getDb()
  const { sql, params } = buildFilterClause(filters)
  const text = query?.trim()
  const textSql = text ? ' AND (title LIKE ? OR summary LIKE ? OR project LIKE ?)' : ''
  const textParam = text ? `%${text}%` : null
  const rows = database
    .prepare(
      `SELECT id, title, substr(summary, 1, 200) AS summary, '' AS body,
              para, kind, status, project, created_at, updated_at
       FROM items
       WHERE status != 'trashed'${sql}${textSql}
       ORDER BY updated_at DESC`,
    )
    .all(...params, ...(textParam ? [textParam, textParam, textParam] : [])) as Record<string, unknown>[]
  return rows.map(rowToItem)
}

/** Project counts without loading note bodies. */
export function listProjectCounts(): Array<{ project: string; noteCount: number }> {
  const rows = getDb()
    .prepare(
      `SELECT project, COUNT(*) AS note_count
       FROM items
       WHERE status != 'trashed' AND project IS NOT NULL AND TRIM(project) != ''
       GROUP BY project`,
    )
    .all() as Array<{ project: string; note_count: number }>
  return rows.map((row) => ({ project: row.project, noteCount: Number(row.note_count) }))
}

/**
 * Find transcript projects whose source marker line matches the requested
 * source — the SQL form of `matchesSource` (#295): the writer emits
 * `source_path: <v>` / `source_url: <v>` lines (media-captions.ts), and each
 * present field is checked independently, like the JS version did.
 */
export function listProjectsBySource(source: { sourcePath?: string; sourceUrl?: string }): Array<{ project: string; noteCount: number }> {
  const rows = getDb()
    .prepare(
      `SELECT project, COUNT(*) AS note_count
       FROM items
       WHERE status != 'trashed' AND kind = 'transcript'
         AND project IS NOT NULL AND TRIM(project) != ''
         AND (
           (? IS NOT NULL AND instr(body, 'source_path: ' || ?) > 0) OR
           (? IS NOT NULL AND instr(body, 'source_url: ' || ?) > 0)
         )
       GROUP BY project`,
    )
    .all(
      source.sourcePath ?? null,
      source.sourcePath ?? null,
      source.sourceUrl ?? null,
      source.sourceUrl ?? null,
    ) as Array<{ project: string; note_count: number }>
  return rows.map((row) => ({ project: row.project, noteCount: Number(row.note_count) }))
}

/**
 * Exact project match. Media ingest/replace uses this to distinguish
 * "intro" from "intro (2)" — listItems is also exact now, but this helper
 * adds an optional kind filter and is kept for clarity.
 */
export function listItemsByProjectExact(project: string, kind?: string): Item[] {
  const database = getDb()
  const sql = kind
    ? "SELECT * FROM items WHERE project = ? AND kind = ? AND status != 'trashed' ORDER BY updated_at DESC"
    : "SELECT * FROM items WHERE project = ? AND status != 'trashed' ORDER BY updated_at DESC"
  const rows = (kind
    ? database.prepare(sql).all(project, kind)
    : database.prepare(sql).all(project)) as Record<string, unknown>[]
  return rows.map(rowToItem)
}

/* ---- Projects (first-class, derived from the `project` field on notes) ---- */

/** Distinct project names with note counts, ordered case-insensitively. */
export function listProjects(): ProjectSummary[] {
  const rows = getDb()
    .prepare(
      `SELECT i.project AS name, COUNT(*) AS count, ps.exam_date AS exam_date
       FROM items i
       LEFT JOIN project_settings ps ON ps.name = i.project
       WHERE i.project IS NOT NULL AND TRIM(i.project) != '' AND i.status != 'trashed'
       GROUP BY i.project
       ORDER BY i.project COLLATE NOCASE`
    )
    .all() as Array<{ name: string; count: number; exam_date: string | null }>
  return rows.map((r) => ({
    name: String(r.name),
    count: Number(r.count),
    examDate: r.exam_date ? String(r.exam_date) : null,
  }))
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * Validate an exam date: `YYYY-MM-DD` that is a real calendar day. Empty or
 * null clears the date (returns null). Throws on anything else.
 */
export function normalizeExamDate(value: string | null | undefined): string | null {
  const v = (value ?? '').trim()
  if (!v) return null
  const m = ISO_DATE.exec(v)
  if (!m) throw new Error('Exam date must be a date like 2026-06-01')
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    throw new Error(`${v} is not a real date`)
  }
  return v
}

/** Settings for one project (an absent row means no settings yet). */
export function getProjectSettings(name: string): ProjectSettings {
  const n = (name ?? '').trim()
  if (!n) return { name: '', examDate: null, multipleChoice: true, examProduct: null, examVersion: null, examObjectives: [] }
  const row = getDb()
    .prepare('SELECT exam_date, mc_mode, exam_product, exam_version, exam_objectives FROM project_settings WHERE name = ?')
    .get(n) as
    | { exam_date: string | null; mc_mode: number; exam_product: string | null; exam_version: string | null; exam_objectives: string | null }
    | undefined
  return {
    name: n,
    examDate: row?.exam_date ? String(row.exam_date) : null,
    multipleChoice: row ? Number(row.mc_mode) !== 0 : true,
    examProduct: row?.exam_product ? String(row.exam_product) : null,
    examVersion: row?.exam_version ? String(row.exam_version) : null,
    examObjectives: splitObjectives(row?.exam_objectives ?? ''),
  }
}

export const MAX_OBJECTIVES = 100

/**
 * Objectives from pasted text: one per line, bullets and numbering removed,
 * blank lines and repeats dropped, each capped at 300 characters. Pure.
 */
export function splitObjectives(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of (text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*•‣◦]|\d+(?:\.\d+)*[.)]?)\s+/, '').replace(/\s+/g, ' ').trim().slice(0, 300)
    const key = line.toLowerCase()
    if (!line || seen.has(key)) continue
    seen.add(key)
    out.push(line)
    if (out.length >= MAX_OBJECTIVES) break
  }
  return out
}

/** Save (or clear, with empty text) the exam's public objectives for a project (#464). */
export function setProjectExamObjectives(name: string, text: string | null | undefined): ProjectSettings {
  const n = (name ?? '').trim()
  if (!n) throw new Error('Pick a project to set its exam objectives')
  const list = splitObjectives(text ?? '')
  const ts = nowIso()
  getDb()
    .prepare(
      `INSERT INTO project_settings (name, exam_objectives, created_at, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET exam_objectives = excluded.exam_objectives, updated_at = excluded.updated_at`
    )
    .run(n, list.length ? list.join('\n') : null, ts, ts)
  return getProjectSettings(n)
}

/**
 * Set (or clear, with empty values) what a project's exam runs on (#464), e.g.
 * product "OpenShift", version "4.21". Plain text, trimmed and capped.
 */
export function setProjectExamVersion(name: string, product: string | null | undefined, version: string | null | undefined): ProjectSettings {
  const n = (name ?? '').trim()
  if (!n) throw new Error('Pick a project to set its exam version')
  const clean = (v: string | null | undefined, max: number) => (v ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null
  const ts = nowIso()
  getDb()
    .prepare(
      `INSERT INTO project_settings (name, exam_product, exam_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET exam_product = excluded.exam_product, exam_version = excluded.exam_version, updated_at = excluded.updated_at`
    )
    .run(n, clean(product, 80), clean(version, 40), ts, ts)
  return getProjectSettings(n)
}

/** Set (or clear, with null/'') a project's exam date. */
export function setProjectExamDate(name: string, examDate: string | null | undefined): ProjectSettings {
  const n = (name ?? '').trim()
  if (!n) throw new Error('Pick a project to set its exam date')
  const date = normalizeExamDate(examDate)
  const ts = nowIso()
  getDb()
    .prepare(
      `INSERT INTO project_settings (name, exam_date, created_at, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET exam_date = excluded.exam_date, updated_at = excluded.updated_at`
    )
    .run(n, date, ts, ts)
  return getProjectSettings(n)
}

/** Turn "Ask multiple-choice questions as multiple choice" on or off for a project (#324). */
export function setProjectMultipleChoice(name: string, on: boolean): ProjectSettings {
  const n = (name ?? '').trim()
  if (!n) throw new Error('Pick a project to change this setting')
  const ts = nowIso()
  getDb()
    .prepare(
      `INSERT INTO project_settings (name, exam_date, mc_mode, created_at, updated_at)
       VALUES (?, NULL, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET mc_mode = excluded.mc_mode, updated_at = excluded.updated_at`
    )
    .run(n, on ? 1 : 0, ts, ts)
  return getProjectSettings(n)
}

/** Whether a project asks multiple-choice cards as multiple choice (default on; no project = on). */
export function projectMultipleChoice(name: string | null | undefined): boolean {
  return getProjectSettings(name ?? '').multipleChoice
}

/**
 * Carry `from`'s settings to `to` on rename or merge. The destination keeps its
 * own exam date when it has one; otherwise it takes the source's. The source
 * row is removed either way.
 */
function moveProjectSettings(database: Database.Database, from: string, to: string): void {
  const src = database.prepare('SELECT * FROM project_settings WHERE name = ?').get(from) as
    | { exam_date: string | null; mc_mode: number; created_at: string }
    | undefined
  if (!src) return
  const dst = database.prepare('SELECT exam_date FROM project_settings WHERE name = ?').get(to) as
    | { exam_date: string | null }
    | undefined
  const ts = nowIso()
  if (!dst) {
    database
      .prepare('INSERT INTO project_settings (name, exam_date, mc_mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(to, src.exam_date, src.mc_mode, src.created_at, ts)
  } else if (!dst.exam_date && src.exam_date) {
    database.prepare('UPDATE project_settings SET exam_date = ?, updated_at = ? WHERE name = ?').run(src.exam_date, ts, to)
  }
  database.prepare('DELETE FROM project_settings WHERE name = ?').run(from)
}

/** Rename a project (exact match) across notes and chat profiles. */
export function renameProject(from: string, to: string): ProjectResult {
  const prev = (from ?? '').trim()
  const next = (to ?? '').trim()
  if (!prev || !next) throw new Error('Both project names are required')
  if (prev === next) return { count: 0 }
  const database = getDb()
  return database.transaction(() => {
    const items = database
      .prepare('UPDATE items SET project = ?, updated_at = ? WHERE project = ?')
      .run(next, nowIso(), prev)
    database.prepare('UPDATE chat_profiles SET project = ? WHERE project = ?').run(next, prev)
    database.prepare('UPDATE media_bookmarks SET project = ? WHERE project = ?').run(next, prev)
    database.prepare('UPDATE media_tutor_questions SET project = ? WHERE project = ?').run(next, prev)
    database.prepare('UPDATE media_guides SET project = ? WHERE project = ?').run(next, prev)
    moveProjectSettings(database, prev, next)
    return { count: items.changes }
  })()
}

/** Move every note (and chat profile) from `from` into `into`. */
export function mergeProject(from: string, into: string): ProjectResult {
  const src = (from ?? '').trim()
  const dst = (into ?? '').trim()
  if (!src || !dst) throw new Error('Both project names are required')
  if (src === dst) return { count: 0 }
  const database = getDb()
  return database.transaction(() => {
    const items = database
      .prepare('UPDATE items SET project = ?, updated_at = ? WHERE project = ?')
      .run(dst, nowIso(), src)
    database.prepare('UPDATE chat_profiles SET project = ? WHERE project = ?').run(dst, src)
    database.prepare('UPDATE media_bookmarks SET project = ? WHERE project = ?').run(dst, src)
    database.prepare('UPDATE media_tutor_questions SET project = ? WHERE project = ?').run(dst, src)
    database.prepare('UPDATE media_guides SET project = ? WHERE project = ?').run(dst, src)
    moveProjectSettings(database, src, dst)
    return { count: items.changes }
  })()
}

/** Delete every note (and chat profile) under a project name. */
export function deleteProject(name: string): ProjectResult {
  const n = (name ?? '').trim()
  if (!n) throw new Error('Project name is required')
  const database = getDb()
  return database.transaction(() => {
    const items = database.prepare('DELETE FROM items WHERE project = ?').run(n)
    database.prepare('DELETE FROM chat_profiles WHERE project = ?').run(n)
    database.prepare('DELETE FROM project_settings WHERE name = ?').run(n)
    database.prepare('DELETE FROM media_bookmarks WHERE project = ?').run(n)
    database.prepare('DELETE FROM media_tutor_questions WHERE project = ?').run(n)
    database.prepare('DELETE FROM media_guides WHERE project = ?').run(n)
    return { count: items.changes }
  })()
}

export function getItem(id: string): Item | null {
  const database = getDb()
  const row = database.prepare('SELECT * FROM items WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined
  return row ? rowToItem(row) : null
}

export function createItem(input: CreateItemInput): Item {
  const database = getDb()
  const id = newId('itm')
  const ts = nowIso()
  const item: Item = {
    id,
    title: input.title.trim() || 'Untitled',
    summary: input.summary ?? null,
    body: input.body ?? '',
    para: input.para ?? 'resources',
    kind: input.kind ?? 'note',
    status: input.status ?? 'active',
    project: input.project ?? null,
    created_at: ts,
    updated_at: ts,
  }
  database
    .prepare(
      `INSERT INTO items (id, title, summary, body, para, kind, status, project, created_at, updated_at)
       VALUES (@id, @title, @summary, @body, @para, @kind, @status, @project, @created_at, @updated_at)`
    )
    .run(item)
  syncItemChunks(database, id, item.body)
  return item
}

/** A note body as it was before an edit: the text and its retrieval chunks. */
export interface NoteBodyBefore {
  body: string
  chunks: string[]
}

type NoteBodyChangeHook = (itemId: string, before: NoteBodyBefore) => void

const noteBodyChangeHooks: NoteBodyChangeHook[] = []

/**
 * Run `hook` after a note's body changes in `updateItem`, once its chunks have
 * been re-derived. Study cards use it to rebuild only the sections that
 * changed (#286). Returns an unsubscribe function. A hook that throws is
 * logged and never fails the save.
 */
export function onNoteBodyChanged(hook: NoteBodyChangeHook): () => void {
  noteBodyChangeHooks.push(hook)
  return () => {
    const i = noteBodyChangeHooks.indexOf(hook)
    if (i >= 0) noteBodyChangeHooks.splice(i, 1)
  }
}

function chunkBodiesOf(database: Database.Database, itemId: string): string[] {
  const rows = database
    .prepare('SELECT body FROM note_chunks WHERE item_id = ? ORDER BY chunk_index')
    .all(itemId) as Array<{ body: string }>
  return rows.map((r) => r.body)
}

export function updateItem(id: string, patch: UpdateItemPatch): Item | null {
  const existing = getItem(id)
  if (!existing) return null

  const updated: Item = {
    ...existing,
    title: patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
    summary: patch.summary !== undefined ? patch.summary : existing.summary,
    body: patch.body !== undefined ? patch.body : existing.body,
    para: patch.para !== undefined ? patch.para : existing.para,
    kind: patch.kind !== undefined ? patch.kind : existing.kind,
    status: patch.status !== undefined ? patch.status : existing.status,
    project: patch.project !== undefined ? patch.project : existing.project,
    updated_at: nowIso(),
  }

  getDb()
    .prepare(
      `UPDATE items SET title=@title, summary=@summary, body=@body, para=@para,
       kind=@kind, status=@status, project=@project, updated_at=@updated_at WHERE id=@id`
    )
    .run(updated)
  if (patch.body !== undefined) {
    const database = getDb()
    const changed = patch.body !== existing.body
    const before: NoteBodyBefore | null = changed
      ? { body: existing.body, chunks: chunkBodiesOf(database, id) }
      : null
    syncItemChunks(database, id, updated.body)
    if (before) {
      for (const hook of [...noteBodyChangeHooks]) {
        try {
          hook(id, before)
        } catch (e) {
          console.error('[lkv] note body hook failed:', e instanceof Error ? e.message : e)
        }
      }
    }
  }
  return updated
}

export function deleteItem(id: string): boolean {
  const result = getDb().prepare('DELETE FROM items WHERE id = ?').run(id)
  return result.changes > 0
}

/* ---- Trash (soft-delete) ---- */

/** Move a note to the trash (status='trashed'). Reversible via restoreItem. */
export function trashItem(id: string): boolean {
  const result = getDb()
    .prepare("UPDATE items SET status = 'trashed', updated_at = ? WHERE id = ? AND status != 'trashed'")
    .run(nowIso(), id)
  return result.changes > 0
}

/** Restore a trashed note back to active. */
export function restoreItem(id: string): boolean {
  const result = getDb()
    .prepare("UPDATE items SET status = 'active', updated_at = ? WHERE id = ?")
    .run(nowIso(), id)
  return result.changes > 0
}

/** Trashed notes, newest first. */
export function listTrashedItems(): Item[] {
  const rows = getDb()
    .prepare("SELECT * FROM items WHERE status = 'trashed' ORDER BY updated_at DESC")
    .all() as Record<string, unknown>[]
  return rows.map(rowToItem)
}

/** Permanently delete everything in the trash. Returns the number removed. */
export function emptyTrash(): number {
  const result = getDb().prepare("DELETE FROM items WHERE status = 'trashed'").run()
  return result.changes
}

/** Run a function in a transaction. On success commits; on error rolls back and re-throws. */
export function runInTransaction<T>(fn: () => T): T {
  const db = getDb()
  db.prepare('BEGIN').run()
  try {
    const result = fn()
    db.prepare('COMMIT').run()
    return result
  } catch (err) {
    db.prepare('ROLLBACK').run()
    throw err
  }
}

export function countItems(): number {
  const row = getDb()
    .prepare("SELECT COUNT(*) AS c FROM items WHERE status != 'trashed'")
    .get() as { c: number }
  return row.c
}

/** Exported for search.ts filter reuse */
export { buildFilterClause }

/* ---- Chat sessions ---- */

function rowToSession(row: Record<string, unknown>): ChatSession {
  return {
    id: String(row.id),
    title: String(row.title),
    mode: (row.mode as ChatMode) || 'grounded',
    filters_json: row.filters_json == null ? null : String(row.filters_json),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

function rowToMessage(row: Record<string, unknown>): ChatMessage {
  return {
    id: String(row.id),
    session_id: String(row.session_id),
    role: row.role as ChatRole,
    // #235: rows written before the warning became metadata may still embed the
    // label; strip it on read so it never reaches the UI, exports or saved notes.
    content: stripUncitedLabel(String(row.content)),
    citations_json: row.citations_json == null ? null : String(row.citations_json),
    hits_json: row.hits_json == null ? null : String(row.hits_json),
    provider_json: row.provider_json == null ? null : String(row.provider_json),
    uncited: Number(row.uncited ?? 0) === 1,
    created_at: String(row.created_at),
  }
}

export function listSessions(): ChatSession[] {
  const rows = getDb()
    .prepare('SELECT * FROM chat_sessions ORDER BY updated_at DESC')
    .all() as Record<string, unknown>[]
  return rows.map(rowToSession)
}

export function createSession(input?: CreateSessionInput): ChatSession {
  const id = newId('ses')
  const ts = nowIso()
  const session: ChatSession = {
    id,
    title: input?.title?.trim() || 'New chat',
    mode: input?.mode ?? 'grounded',
    filters_json: input?.filters ? JSON.stringify(input.filters) : null,
    created_at: ts,
    updated_at: ts,
  }
  getDb()
    .prepare(
      `INSERT INTO chat_sessions (id, title, mode, filters_json, created_at, updated_at)
       VALUES (@id, @title, @mode, @filters_json, @created_at, @updated_at)`
    )
    .run(session)
  return session
}

export function getSession(id: string): ChatSession | null {
  const row = getDb().prepare('SELECT * FROM chat_sessions WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined
  return row ? rowToSession(row) : null
}

export function deleteSession(id: string): boolean {
  const result = getDb().prepare('DELETE FROM chat_sessions WHERE id = ?').run(id)
  return result.changes > 0
}

export function updateSessionTitle(id: string, title: string): ChatSession | null {
  const existing = getSession(id)
  if (!existing) return null
  const updated: ChatSession = {
    ...existing,
    title: title.trim() || existing.title,
    updated_at: nowIso(),
  }
  getDb()
    .prepare('UPDATE chat_sessions SET title = @title, updated_at = @updated_at WHERE id = @id')
    .run(updated)
  return updated
}

export function touchSession(id: string): void {
  getDb()
    .prepare('UPDATE chat_sessions SET updated_at = ? WHERE id = ?')
    .run(nowIso(), id)
}

export function listMessages(sessionId: string): ChatMessage[] {
  const rows = getDb()
    .prepare('SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC')
    .all(sessionId) as Record<string, unknown>[]
  return rows.map(rowToMessage)
}

export function appendMessage(input: {
  session_id: string
  role: ChatRole
  content: string
  citations_json?: string | null
  hits_json?: string | null
  provider_json?: string | null
  uncited?: boolean
}): ChatMessage {
  const id = newId('msg')
  const ts = nowIso()
  const msg: ChatMessage = {
    id,
    session_id: input.session_id,
    role: input.role,
    content: input.content,
    citations_json: input.citations_json ?? null,
    hits_json: input.hits_json ?? null,
    provider_json: input.provider_json ?? null,
    uncited: input.uncited ?? false,
    created_at: ts,
  }
  getDb()
    .prepare(
      `INSERT INTO chat_messages (id, session_id, role, content, citations_json, hits_json, provider_json, uncited, created_at)
       VALUES (@id, @session_id, @role, @content, @citations_json, @hits_json, @provider_json, @uncited, @created_at)`
    )
    .run({ ...msg, uncited: msg.uncited ? 1 : 0 })
  touchSession(input.session_id)
  return msg
}

/* ---- Media chat state (#329) ---- */

function rowToMediaState(row: Record<string, unknown>): MediaStateRow {
  return {
    videoKey: String(row.video_key),
    project: String(row.project ?? ''),
    sessionId: row.session_id == null ? null : String(row.session_id),
    lastPositionSec: Number(row.last_position_sec ?? 0),
    voice: row.voice == null ? null : String(row.voice),
    followPlayhead: Number(row.follow_playhead ?? 1) === 1,
    updatedAt: String(row.updated_at),
  }
}

/** Per-video Media chat state, or null when this video was never studied. */
export function getMediaState(videoKey: string): MediaStateRow | null {
  const row = getDb().prepare('SELECT * FROM media_state WHERE video_key = ?').get(videoKey) as
    | Record<string, unknown>
    | undefined
  return row ? rowToMediaState(row) : null
}

/** Most recently saved per-video state — the video to reopen on mount (#329). */
export function getLatestMediaState(): MediaStateRow | null {
  // rowid breaks ties when two saves land in the same millisecond.
  const row = getDb()
    .prepare('SELECT * FROM media_state ORDER BY updated_at DESC, rowid DESC LIMIT 1')
    .get() as Record<string, unknown> | undefined
  return row ? rowToMediaState(row) : null
}

/** Upsert per-video state. Called throttled (~5 s) while a video is open. */
export function setMediaState(input: MediaStateInput): MediaStateRow {
  const existing = getMediaState(input.videoKey)
  const row: MediaStateRow = {
    videoKey: input.videoKey,
    project: input.project ?? existing?.project ?? '',
    sessionId: input.sessionId !== undefined ? input.sessionId : (existing?.sessionId ?? null),
    lastPositionSec: input.lastPositionSec ?? existing?.lastPositionSec ?? 0,
    voice: input.voice !== undefined ? input.voice : (existing?.voice ?? null),
    followPlayhead: input.followPlayhead ?? existing?.followPlayhead ?? true,
    updatedAt: nowIso(),
  }
  getDb()
    .prepare(
      `INSERT INTO media_state (video_key, project, session_id, last_position_sec, voice, follow_playhead, updated_at)
       VALUES (@video_key, @project, @session_id, @last_position_sec, @voice, @follow_playhead, @updated_at)
       ON CONFLICT(video_key) DO UPDATE SET
         project = excluded.project,
         session_id = excluded.session_id,
         last_position_sec = excluded.last_position_sec,
         voice = excluded.voice,
         follow_playhead = excluded.follow_playhead,
         updated_at = excluded.updated_at`
    )
    .run({
      video_key: row.videoKey,
      project: row.project,
      session_id: row.sessionId,
      last_position_sec: row.lastPositionSec,
      voice: row.voice,
      follow_playhead: row.followPlayhead ? 1 : 0,
      updated_at: row.updatedAt,
    })
  return row
}

/* ---- Prompts ---- */

function rowToPrompt(row: Record<string, unknown>): Prompt {
  return {
    id: String(row.id),
    name: String(row.name),
    body: String(row.body),
    description: row.description == null ? null : String(row.description),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

export function listPrompts(): Prompt[] {
  const rows = getDb()
    .prepare('SELECT * FROM prompts ORDER BY name ASC')
    .all() as Record<string, unknown>[]
  return rows.map(rowToPrompt)
}

export function getPrompt(id: string): Prompt | null {
  const row = getDb().prepare('SELECT * FROM prompts WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined
  return row ? rowToPrompt(row) : null
}

export function createPrompt(input: CreatePromptInput): Prompt {
  const id = newId('prm')
  const ts = nowIso()
  const prompt: Prompt = {
    id,
    name: input.name.trim() || 'Untitled prompt',
    body: input.body ?? '',
    description: input.description ?? null,
    created_at: ts,
    updated_at: ts,
  }
  getDb()
    .prepare(
      `INSERT INTO prompts (id, name, body, description, created_at, updated_at)
       VALUES (@id, @name, @body, @description, @created_at, @updated_at)`
    )
    .run(prompt)
  return prompt
}

export function updatePrompt(id: string, patch: UpdatePromptPatch): Prompt | null {
  const existing = getPrompt(id)
  if (!existing) return null
  const updated: Prompt = {
    ...existing,
    name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
    body: patch.body !== undefined ? patch.body : existing.body,
    description: patch.description !== undefined ? patch.description : existing.description,
    updated_at: nowIso(),
  }
  getDb()
    .prepare(
      `UPDATE prompts SET name=@name, body=@body, description=@description, updated_at=@updated_at
       WHERE id=@id`
    )
    .run(updated)
  return updated
}

export function deletePrompt(id: string): boolean {
  const result = getDb().prepare('DELETE FROM prompts WHERE id = ?').run(id)
  return result.changes > 0
}

/** Unique prompt name: if taken, append " (2)", " (3)", … (used by import, #164). */
export function uniquePromptName(desired: string): string {
  const base = desired.trim() || 'Imported personality'
  const rows = getDb().prepare('SELECT name FROM prompts').all() as Array<{ name: string }>
  const taken = new Set(rows.map((r) => r.name.toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  let n = 2
  while (taken.has(`${base} (${n})`.toLowerCase())) n += 1
  return `${base} (${n})`
}

/* ---- Chat profiles ---- */

function rowToChatProfile(row: Record<string, unknown>): ChatProfile {
  return {
    id: String(row.id),
    name: String(row.name),
    prompt_id: String(row.prompt_id),
    project: String(row.project ?? ''),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

export function listChatProfiles(): ChatProfile[] {
  const rows = getDb()
    .prepare('SELECT * FROM chat_profiles ORDER BY name COLLATE NOCASE ASC')
    .all() as Record<string, unknown>[]
  return rows.map(rowToChatProfile)
}

export function getChatProfile(id: string): ChatProfile | null {
  const row = getDb().prepare('SELECT * FROM chat_profiles WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined
  return row ? rowToChatProfile(row) : null
}

/** Unique name: if taken, append " (2)", " (3)", … */
function uniqueProfileName(desired: string, excludeId?: string): string {
  const base = desired.trim() || 'Untitled profile'
  const rows = getDb()
    .prepare('SELECT id, name FROM chat_profiles')
    .all() as Array<{ id: string; name: string }>
  const taken = new Set(
    rows.filter((r) => r.id !== excludeId).map((r) => r.name.toLowerCase()),
  )
  if (!taken.has(base.toLowerCase())) return base
  let n = 2
  while (taken.has(`${base} (${n})`.toLowerCase())) n += 1
  return `${base} (${n})`
}

export function createChatProfile(input: CreateChatProfileInput): ChatProfile {
  const id = newId('prf')
  const ts = nowIso()
  const profile: ChatProfile = {
    id,
    name: uniqueProfileName(input.name),
    prompt_id: (input.promptId ?? '').trim(),
    project: (input.project ?? '').trim(),
    created_at: ts,
    updated_at: ts,
  }
  getDb()
    .prepare(
      `INSERT INTO chat_profiles (id, name, prompt_id, project, created_at, updated_at)
       VALUES (@id, @name, @prompt_id, @project, @created_at, @updated_at)`,
    )
    .run(profile)
  return profile
}

export function updateChatProfile(id: string, patch: UpdateChatProfilePatch): ChatProfile | null {
  const existing = getChatProfile(id)
  if (!existing) return null
  const nextName =
    patch.name !== undefined ? uniqueProfileName(patch.name, id) : existing.name
  const updated: ChatProfile = {
    ...existing,
    name: nextName,
    prompt_id:
      patch.promptId !== undefined ? patch.promptId.trim() : existing.prompt_id,
    project: patch.project !== undefined ? patch.project.trim() : existing.project,
    updated_at: nowIso(),
  }
  getDb()
    .prepare(
      `UPDATE chat_profiles SET name=@name, prompt_id=@prompt_id, project=@project, updated_at=@updated_at
       WHERE id=@id`,
    )
    .run(updated)
  return updated
}

export function deleteChatProfile(id: string): boolean {
  const result = getDb().prepare('DELETE FROM chat_profiles WHERE id = ?').run(id)
  return result.changes > 0
}

/** Friendlier default voice — avoid leading with vault/SQLite/FTS/PARA jargon. */
export const GROUNDED_HELPER_BODY = `You are a friendly helper for the user's personal notes.

Tone:
- Answer in plain, everyday language. Prefer short paragraphs.
- Do not lead with how the vault works (SQLite, FTS5, PARA, BM25, Electron, etc.) unless the user asks how the app or search works.
- Stay warm and practical; explain ideas from the notes, not the storage engine.

Grounding (always):
- Use only the retrieved passages for facts.
- Cite supporting notes with square-bracket item IDs exactly as given, e.g. [itm_abc123].
- If the passages are not enough, say you don't know from these notes — do not invent.`

export const GROUNDED_HELPER_DESC =
  'Friendly everyday answers from your notes — cites itm_ IDs; skips vault jargon unless asked'


/** True when body still looks like an old technical / ultra-terse seed. */
function groundedBodyLooksStale(body: string): boolean {
  const b = (body ?? '').trim()
  if (!b) return true
  if (/SQLite|FTS5|BM25|better-sqlite|PARA metadata/i.test(b)) return true
  // Legacy one-liner seed
  if (/^Be precise and stick closely to the retrieved passages/i.test(b)) return true
  return false
}

/**
 * One-time-ish ensure: rename Grounded default → Grounded helper and refresh
 * body when it still looks like the old technical / terse seed.
 */
export function ensureFriendlyGroundedHelper(database?: Database.Database): void {
  const database_ = database ?? getDb()
  const prev = db
  db = database_
  try {
    const prompts = listPrompts()
    const existing =
      prompts.find((p) => p.name === 'Grounded helper') ||
      prompts.find((p) => p.name === 'Grounded default')
    if (!existing) {
      createPrompt({
        name: 'Grounded helper',
        body: GROUNDED_HELPER_BODY,
        description: GROUNDED_HELPER_DESC,
      })
      return
    }
    const needsName = existing.name !== 'Grounded helper'
    const needsBody = groundedBodyLooksStale(existing.body)
    if (needsName || needsBody) {
      updatePrompt(existing.id, {
        ...(needsName ? { name: 'Grounded helper' } : {}),
        ...(needsBody
          ? { body: GROUNDED_HELPER_BODY, description: GROUNDED_HELPER_DESC }
          : {}),
      })
    }
  } finally {
    db = prev ?? database_
  }
}

function seedPromptsIfEmpty(database: Database.Database): void {
  const row = database.prepare('SELECT COUNT(*) AS c FROM prompts').get() as { c: number }
  if (row.c > 0) {
    ensureFriendlyGroundedHelper(database)
    return
  }

  const seeds: CreatePromptInput[] = [
    {
      name: 'Grounded helper',
      body: GROUNDED_HELPER_BODY,
      description: GROUNDED_HELPER_DESC,
    },
    {
      name: 'Concise bullets',
      body: 'Answer in concise bullet points. Each bullet should cite a source when possible.',
      description: 'Short bullet-list answers with citations',
    },
    {
      name: 'Socratic coach',
      body: 'Respond as a Socratic coach: clarify the question, ask one follow-up if needed, then answer from the passages.',
      description: 'Coaching tone with clarifying questions',
    },
  ]

  const prev = db
  db = database
  try {
    for (const s of seeds) {
      createPrompt(s)
    }
  } finally {
    db = prev ?? database
  }
}

/**
 * Seed the self-documenting "Vault guide" notes (#163), which replace the
 * older "Getting started" samples. Behaviour:
 *
 * - Fresh install: insert the guide, record its ids + content version.
 * - Pre-existing vault that predates seeding: mark seeded, inject nothing.
 * - Already seeded, notes still present, but an older content version: delete
 *   and re-insert so the guide stays current across releases.
 * - Already seeded and the user removed the guide: never re-seed.
 */
function seedGuideNotes(database: Database.Database, alreadyExisting: boolean): void {
  const seeded = getMeta(database, GUIDE_NOTES_SEEDED_KEY) === '1'
  if (seeded) {
    if (!guideNotesStillPresent(database)) return // user removed them — respect it
    if (guideVersion(database) < GUIDE_VERSION) refreshGuide(database)
    return
  }

  if (alreadyExisting) {
    // Pre-#41 vault: it already had its chance to show (and maybe remove) the
    // samples — mark seeded without injecting anything.
    setMeta(database, GUIDE_NOTES_SEEDED_KEY, '1')
    setMeta(database, GUIDE_VERSION_KEY, String(GUIDE_VERSION))
    return
  }

  insertGuide(database)
}

function guideVersion(database: Database.Database): number {
  const raw = getMeta(database, GUIDE_VERSION_KEY)
  const n = raw == null ? NaN : Number(raw)
  return Number.isFinite(n) ? n : 0
}

function guideNotesStillPresent(database: Database.Database): boolean {
  const ids = getGuideNoteIds(database)
  if (ids.length === 0) return false
  const get = database.prepare('SELECT 1 FROM items WHERE id = ?')
  return ids.some((id) => !!get.get(id))
}

/** The guide, dogfooding PARA groups, kinds, status and projects (#163). */
const GUIDE_SEEDS: CreateItemInput[] = [
  {
    title: 'Welcome to Vault',
    summary: 'What Vault is, and how this self-documenting guide works',
    body: `This note is part of the Vault guide, a project that teaches Vault using its own concepts. Every note here is a real note, so the examples are searchable and citable — try asking about "PARA" or "citations".

When you are ready, remove the guide with the "Remove guide" button in the notes rail. It will not come back.`,
    para: 'resources',
    kind: 'note',
    status: 'active',
    project: VAULT_GUIDE_PROJECT,
  },
  {
    title: 'PARA: Projects, Areas, Resources, Archives',
    summary: 'The four note groups and when to use each',
    body: `Vault organises notes into four PARA groups:

- Projects — short, goal-driven efforts with an end date (plan a trip, ship a feature).
- Areas — ongoing responsibilities you maintain over time (health, finances, a team).
- Resources — reference material you reach for (articles, books, docs, snippets).
- Archives — anything inactive you want to keep out of the way.

Pick the group that matches how you use the note. Groups are filters you can combine with a project, type and status.`,
    para: 'areas',
    kind: 'docs',
    status: 'active',
    project: VAULT_GUIDE_PROJECT,
  },
  {
    title: 'Kinds and status',
    summary: 'What a note type and status mean',
    body: `Every note has a type (kind) and a status.

Kinds: note (default), article, book, docs, blog, reference, and transcript (media captions). Kinds are free-form labels to help you filter.

Status: active (searchable and used in answers), archived (kept but out of the way), and ai-draft (a note saved from an answer, waiting for you to confirm it).`,
    para: 'resources',
    kind: 'docs',
    status: 'active',
    project: VAULT_GUIDE_PROJECT,
  },
  {
    title: 'Citations: the numbered [1] links',
    summary: 'How answers cite the notes they used',
    body: `Every point in an answer ends with a numbered citation like [1] or [2]. Click a number, or the matching numbered chip under the answer, to open the note it came from.

Citations only point at notes that were actually retrieved, so you can trace any claim back to its source. If nothing in your notes answers the question, Vault says so instead of guessing.`,
    para: 'resources',
    kind: 'note',
    status: 'active',
    project: VAULT_GUIDE_PROJECT,
  },
  {
    title: 'Projects and project-scoped Ask',
    summary: 'How projects group notes and scope your questions',
    body: `A project groups related notes together. Set a note's project from its editor, or type a new name to create one.

In Ask, choose a project (under Customize → Project) to ground answers in just those notes. Leave it on "All" to search everything.`,
    para: 'projects',
    kind: 'note',
    status: 'active',
    project: VAULT_GUIDE_PROJECT,
  },
  {
    title: 'Profiles and personalities',
    summary: 'Personalities change style, never the grounding rules',
    body: `A personality changes how answers are written — for example concise bullets or a Socratic coach — but never the grounding rules. Answers still come only from your notes and still cite them.

Save a personality and project together as a profile to reuse it in one click.`,
    para: 'areas',
    kind: 'note',
    status: 'active',
    project: VAULT_GUIDE_PROJECT,
  },
  {
    title: 'Media chat',
    summary: 'Turn a video or audio transcript into searchable notes',
    body: `Media chat turns a video or audio transcript into searchable, citable notes. Paste a YouTube URL or open a local media file with its captions.

It is available from the Plugins menu. You can then ask about the media and jump to the exact moment a citation came from.`,
    para: 'areas',
    kind: 'note',
    status: 'active',
    project: VAULT_GUIDE_PROJECT,
  },
  {
    title: 'How grounding works',
    summary: 'Why answers are cited and can say "I don\'t know"',
    body: `Vault first searches your notes, then sends only the matching passages to the model with fixed rules: answer from those passages, cite them, and say so when they don't cover the question.

If nothing matches, Vault answers "I couldn't find that in your notes" without calling a model. Short, focused notes that reuse your own words search best.`,
    para: 'archives',
    kind: 'docs',
    status: 'active',
    project: VAULT_GUIDE_PROJECT,
  },
  {
    title: 'Adding your own notes',
    summary: 'The three ways to get content into Vault',
    body: `Add content three ways:

- New note — write one from scratch.
- Import Markdown — bulk-import a folder of Markdown or Obsidian notes.
- Add from URL — fetch a web page and save it as a note.

Once your own notes are in, you can remove this guide with the "Remove guide" button.`,
    para: 'projects',
    kind: 'note',
    status: 'active',
    project: VAULT_GUIDE_PROJECT,
  },
]

function insertGuide(database: Database.Database): void {
  const ids = GUIDE_SEEDS.map((s) => createItem(s).id)
  setMeta(database, GUIDE_NOTE_IDS_KEY, JSON.stringify(ids))
  setMeta(database, GUIDE_NOTES_SEEDED_KEY, '1')
  setMeta(database, GUIDE_VERSION_KEY, String(GUIDE_VERSION))
}

/** Delete the existing guide notes and re-seed the current content. */
function refreshGuide(database: Database.Database): void {
  const ids = getGuideNoteIds(database)
  runInTransaction(() => {
    const del = database.prepare('DELETE FROM items WHERE id = ?')
    for (const id of ids) del.run(id)
    insertGuide(database)
  })
}

/** Read the ids of the seeded guide notes from the `meta` table. */
function getGuideNoteIds(database: Database.Database): string[] {
  const raw = getMeta(database, GUIDE_NOTE_IDS_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** Guide notes that still exist (empty once the user removed them, or for pre-#139 vaults). */
export function listSampleNotes(): Item[] {
  const database = getDb()
  const ids = getGuideNoteIds(database)
  if (ids.length === 0) return []
  const found: Item[] = []
  const get = database.prepare('SELECT * FROM items WHERE id = ?')
  for (const id of ids) {
    const row = get.get(id) as Record<string, unknown> | undefined
    if (row) found.push(rowToItem(row))
  }
  return found
}

/** Delete the seeded guide notes in one transaction. Returns how many were removed. */
export function removeSampleNotes(): number {
  const database = getDb()
  const ids = getGuideNoteIds(database)
  if (ids.length === 0) return 0
  return runInTransaction(() => {
    const del = database.prepare('DELETE FROM items WHERE id = ?')
    let removed = 0
    for (const id of ids) {
      removed += del.run(id).changes
    }
    return removed
  })
}
