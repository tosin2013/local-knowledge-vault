/**
 * Hands-on labs (#464): practice for exams where you work on a live system
 * (CKA/CKAD, RHCSA, EX280 …).
 *
 *   generateLab   project notes → a scenario with timed tasks, hints, a check
 *                 command per task and hidden solution steps. Every step cites
 *                 the note it came from, or says "Not in your notes".
 *   checkLabTask  the learner pastes what the check printed; Vault compares it
 *                 with the expected text. Vault never runs commands.
 *   missLabTask   a task the learner couldn't do: the notes behind it come back
 *                 in Study as due cards, like quiz misses.
 *
 * Grounding follows the app's rules (generate.ts): only the notes' passages, and
 * citations are checked against the notes that were sent. A lab is saved as an
 * ordinary `lab` note (so it can be read, searched and deleted like any note)
 * plus a `labs` row holding the tasks and progress.
 */
import { createItem, getDb, getItem, getProjectSettings, listItems, newId, nowIso } from './db'
import { searchQuery } from './search'
import { getProjectReadiness } from './readiness'
import { llmGenerate } from './llm'
import { teachMissed, parseJsonReply, noteSections } from './teach'
import type {
  Item,
  Lab,
  LabCheck,
  LabCheckInput,
  LabCheckResult,
  LabGenerateInput,
  LabGenerateResult,
  LabStep,
  LabSummary,
  LabSuggestion,
  LabSuggestions,
  LabTask,
  ObjectiveCoverage,
  VersionLeftovers,
} from './types'

export const LAB_KIND = 'lab'
export const NOT_IN_NOTES_STEP = 'Not in your notes'
export const MAX_LAB_TASKS = 6
const MAX_LAB_NOTES = 8
const PASSAGE_CHARS = 1500
const MAX_OUTPUT_CHARS = 20_000
/** Kinds that are Vault's own study material, not sources for a lab. */
const NOT_SOURCES = new Set([LAB_KIND, 'practice-test', 'transcript'])

type Generate = (input: { system?: string; prompt: string }) => Promise<{ ok: true; text: string } | { ok: false; error: string }>
export interface LabDeps {
  generate?: Generate
}

const LAB_RULES = `You write hands-on practice labs for a learner preparing for a performance-based exam, using ONLY their notes.
Use ONLY the numbered passages below. Never add commands, flags, file paths or facts that are not in the passages.
Every solution step must give the exact id of the passage it comes from. If a step is needed but no passage covers it, set its id to "" — never guess.
Do not reproduce real exam questions; write a fresh scenario from the notes.
Use plain, everyday language. No markdown.`

function passagesFor(notes: Item[]): string {
  return notes.map((n, i) => `[Passage ${i + 1}] id=${n.id}\ntitle: ${n.title}\n${(n.body ?? '').slice(0, PASSAGE_CHARS)}`).join('\n\n')
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const stripCitations = (t: string) => t.replace(/\s*\[itm_[^\]\s]*\]/g, '').trim()

/** The version a saved documentation page was for, from its "From: … · version X" line. Pure. */
export function noteDocVersion(body: string | null | undefined): string | null {
  const m = /^From: .*documentation search.*· version (\S+)\s*$/m.exec(body ?? '')
  return m && m[1] !== 'unknown' ? m[1] : null
}

/** "v1.33", "1.33" and "1.33.0" are the same version for comparison. Pure. */
export function sameVersion(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase().replace(/^v/, '').replace(/(\.0)+$/, '')
  return !!norm(a) && norm(a) === norm(b)
}

/** Validate the model's lab against the notes it was given. Pure. */
export function labFromModel(parsed: unknown, notes: Item[]): { scenario: string; minutes: number; tasks: LabTask[] } | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const r = parsed as Record<string, unknown>
  const byId = new Map(notes.map((n) => [n.id, n]))
  const tasks: LabTask[] = []
  for (const raw of Array.isArray(r.tasks) ? r.tasks : []) {
    if (!raw || typeof raw !== 'object') continue
    const t = raw as Record<string, unknown>
    const title = stripCitations(str(t.title))
    const steps: LabStep[] = []
    for (const sRaw of Array.isArray(t.steps) ? t.steps : []) {
      const sr = (sRaw && typeof sRaw === 'object' ? sRaw : { text: sRaw }) as Record<string, unknown>
      const text = stripCitations(str(sr.text))
      if (!text) continue
      // A step may name its note in `id` or as a citation in its text; anything not sent is "not in your notes".
      const cited = /\[(itm_[^\]\s]*)\]/.exec(str(sr.text))?.[1]
      const id = byId.has(str(sr.id)) ? str(sr.id) : cited && byId.has(cited) ? cited : null
      const note = id ? byId.get(id)! : null
      steps.push(note ? { text, sourceId: note.id, sourceTitle: note.title, noteVersion: noteDocVersion(note.body) } : { text, sourceId: null })
    }
    if (!title || !steps.length) continue
    const c = (t.check && typeof t.check === 'object' ? t.check : {}) as Record<string, unknown>
    const check: LabCheck | null = str(c.command) && str(c.expect) ? { command: str(c.command), expect: str(c.expect) } : null
    tasks.push({ title, hint: stripCitations(str(t.hint)), steps, check, status: 'todo' })
    if (tasks.length >= MAX_LAB_TASKS) break
  }
  // A lab with no step from the notes isn't grounded in them.
  if (!tasks.some((t) => t.steps.some((s) => s.sourceId))) return null
  const minutes = Math.round(Number(r.minutes))
  return {
    scenario: stripCitations(str(r.scenario)) || 'Work through these tasks on your own practice system.',
    minutes: Number.isFinite(minutes) && minutes > 0 ? Math.min(minutes, 240) : tasks.length * 8,
    tasks,
  }
}

const COMMAND_LINE = /^\s*(?:\$\s+|#\s+)?(?:sudo\s+)?(?:kubectl|oc|helm|podman|docker|systemctl|nmcli|firewall-cmd|dnf|yum|lvcreate|vgcreate|pvcreate|mkfs\S*|mount|useradd|chmod|chown|semanage|restorecon|etcdctl|crictl|kubeadm|ansible\S*|tar|ssh|curl)\b.*$/

/** The no-model lab: one task per note section that holds commands, cited to its note. Pure. */
export function fallbackLab(notes: Item[]): { scenario: string; minutes: number; tasks: LabTask[] } | null {
  const tasks: LabTask[] = []
  for (const note of notes) {
    for (const sec of noteSections(note.body ?? '')) {
      const fenced = [...sec.text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].flatMap((m) => m[1].split('\n'))
      const lines = (fenced.length ? fenced : sec.text.split('\n')).map((l) => l.trim()).filter((l) => COMMAND_LINE.test(l))
      if (!lines.length) continue
      const title = sec.heading ?? note.title
      tasks.push({
        title: `Do what your note describes: ${title}`,
        hint: `Your note “${note.title}” covers this.`,
        steps: lines.slice(0, 6).map((l) => ({ text: l.replace(/^\s*[$#]\s+/, ''), sourceId: note.id, sourceTitle: note.title, noteVersion: noteDocVersion(note.body) })),
        check: null,
        status: 'todo',
      })
      if (tasks.length >= MAX_LAB_TASKS) break
    }
    if (tasks.length >= MAX_LAB_TASKS) break
  }
  return tasks.length ? { scenario: 'Practise the commands from your notes on your own practice system.', minutes: tasks.length * 8, tasks } : null
}

function labNotes(input: LabGenerateInput): Item[] {
  const project = (input.project ?? '').trim()
  const usable = (n: Item | null | undefined): n is Item => !!n && n.status !== 'trashed' && !NOT_SOURCES.has(n.kind) && (n.body ?? '').trim().length > 0
  const topic = (input.topic ?? '').trim()
  if (topic) {
    const hits = searchQuery({ text: topic, filters: { project }, limit: 30 }).hits
    const notes = hits.map((h) => getItem(h.id)).filter(usable)
    return notes.slice(0, MAX_LAB_NOTES)
  }
  return listItems({ project }).filter(usable).slice(0, MAX_LAB_NOTES)
}

const defaultGenerate: Generate = async (input) => {
  const r = await llmGenerate(input)
  return r.ok ? { ok: true, text: r.text } : { ok: false, error: r.error }
}

/** The readable lab note. Solutions go last, under their own heading. Pure. */
export function labNoteBody(lab: Pick<Lab, 'scenario' | 'minutes' | 'tasks' | 'examProduct' | 'examVersion' | 'topic'>): string {
  const exam = [lab.examProduct, lab.examVersion].filter(Boolean).join(' ')
  const out = [
    `Scenario: ${lab.scenario}`,
    `Time: ${lab.minutes} minutes${exam ? ` · Exam: ${exam}` : ''}`,
    '',
    '## Tasks',
    ...lab.tasks.flatMap((t, i) => [
      `${i + 1}. ${t.title}`,
      ...(t.hint ? [`   Hint: ${t.hint}`] : []),
      ...(t.check ? [`   Check: \`${t.check.command}\` should show: ${t.check.expect}`] : []),
    ]),
    '',
    '## Solutions',
    ...lab.tasks.flatMap((t, i) => [
      `### ${i + 1}. ${t.title}`,
      ...t.steps.map((s) => `- ${s.text} ${s.sourceId ? `[${s.sourceId}]` : `(${NOT_IN_NOTES_STEP})`}`),
    ]),
  ]
  return out.join('\n')
}

export async function generateLab(input: LabGenerateInput, deps: LabDeps = {}): Promise<LabGenerateResult> {
  const project = (input?.project ?? '').trim()
  if (!project) throw new Error('Pick a project to make a lab from')
  const topic = (input.topic ?? '').trim()
  const notes = labNotes({ project, topic })
  if (!notes.length) {
    return { lab: null, notFound: true, notice: topic ? `No notes in ${project} match “${topic}”.` : `${project} has no notes to make a lab from yet.` }
  }
  const settings = getProjectSettings(project)
  const exam = [settings.examProduct, settings.examVersion].filter(Boolean).join(' ')
  const prompt = `${passagesFor(notes)}

Write one hands-on lab${topic ? ` about "${topic}"` : ''}${exam ? ` for the ${exam} exam` : ''}: a short scenario and 2 to ${MAX_LAB_TASKS} tasks the learner does on their own practice system.
Return ONLY a JSON object:
{"scenario":"one or two sentences","minutes":number for exam pace,"tasks":[{"title":"what to do, specific (names, counts, ports)","hint":"a nudge that doesn't give the answer","steps":[{"text":"one solution step or exact command from the passages","id":"the passage id, or \\"\\" if no passage covers it"}],"check":{"command":"a read-only command the learner runs to check the task","expect":"text its output should contain; one item per line"}}]}`
  const gen = await (deps.generate ?? defaultGenerate)({ system: LAB_RULES, prompt })
  let built = gen.ok ? labFromModel(parseJsonReply(gen.text), notes) : null
  let notice: string | undefined
  if (!built) {
    built = fallbackLab(notes)
    if (!built) {
      return {
        lab: null,
        offline: !gen.ok,
        notice: gen.ok
          ? 'The model’s lab didn’t check out against your notes, and your notes have no commands to practise yet.'
          : 'No AI model answered, and your notes have no commands to practise yet.',
      }
    }
    notice = gen.ok
      ? 'The model’s lab didn’t check out against your notes, so these tasks come straight from the commands in your notes.'
      : 'No AI model answered, so these tasks come straight from the commands in your notes.'
  }
  const draft = { ...built, topic, examProduct: settings.examProduct ?? null, examVersion: settings.examVersion ?? null }
  const title = `Lab: ${topic || project}`
  const item = createItem({ title, summary: built.scenario.slice(0, 300), body: labNoteBody(draft), para: 'projects', kind: LAB_KIND, status: 'active', project })
  const ts = nowIso()
  const lab: Lab = { id: newId('lab'), itemId: item.id, project, ...draft, createdAt: ts }
  saveLab(lab, true)
  return { lab, offline: !gen.ok, ...(notice ? { notice } : {}) }
}

function saveLab(lab: Lab, create = false): void {
  const { id, itemId, createdAt, ...rest } = lab
  const json = JSON.stringify(rest)
  const ts = nowIso()
  if (create) getDb().prepare('INSERT INTO labs (id, item_id, json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, itemId, json, createdAt, ts)
  else getDb().prepare('UPDATE labs SET json = ?, updated_at = ? WHERE id = ?').run(json, ts, id)
}

type LabRow = { id: string; item_id: string; json: string; created_at: string }
function rowToLab(r: LabRow): Lab | null {
  try {
    const d = JSON.parse(r.json) as Omit<Lab, 'id' | 'itemId' | 'createdAt'>
    if (!Array.isArray(d.tasks)) return null
    return { ...d, id: r.id, itemId: r.item_id, createdAt: r.created_at }
  } catch {
    return null
  }
}

export function getLab(id: string): Lab | null {
  const r = getDb()
    .prepare(`SELECT l.id, l.item_id, l.json, l.created_at FROM labs l JOIN items i ON i.id = l.item_id WHERE l.id = ? AND i.status != 'trashed'`)
    .get(String(id ?? '')) as LabRow | undefined
  return r ? rowToLab(r) : null
}

/** Labs, newest first; only one project's when given. Labs whose note is trashed are left out. */
export function listLabs(project?: string | null): LabSummary[] {
  const p = (project ?? '').trim()
  const rows = getDb()
    .prepare(
      `SELECT l.id, l.item_id, l.json, l.created_at, i.title FROM labs l JOIN items i ON i.id = l.item_id
       WHERE i.status != 'trashed'${p ? ' AND i.project = ?' : ''} ORDER BY l.created_at DESC`
    )
    .all(...(p ? [p] : [])) as Array<LabRow & { title: string }>
  return rows.flatMap((r) => {
    const lab = rowToLab(r)
    if (!lab) return []
    return [{ id: lab.id, itemId: lab.itemId, title: r.title, topic: lab.topic, project: lab.project, createdAt: lab.createdAt, done: lab.tasks.filter((t) => t.status === 'done').length, total: lab.tasks.length }]
  })
}

/** Lower-case, unify quotes, collapse spaces: so `"3"` matches `3` and spacing doesn't matter. Pure. */
export function normalizeOutput(text: string): string {
  return (text ?? '').toLowerCase().replace(/[“”"'‘’`]/g, '').replace(/\s+/g, ' ').trim()
}

/** Which expected pieces (one per line) the output doesn't contain. Pure. */
export function missingExpected(expect: string, output: string): string[] {
  const out = normalizeOutput(output)
  return (expect ?? '')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
    .filter((piece) => !out.includes(normalizeOutput(piece)))
}

function taskOf(labId: string, taskIndex: number): { lab: Lab; task: LabTask } {
  const lab = getLab(labId)
  if (!lab) throw new Error('That lab was deleted')
  const task = lab.tasks[Number(taskIndex)]
  if (!task) throw new Error('That task is not in this lab')
  return { lab, task }
}

export function checkLabTask(input: LabCheckInput): LabCheckResult {
  const { lab, task } = taskOf(input?.labId, input?.taskIndex)
  const output = String(input.output ?? '').slice(0, MAX_OUTPUT_CHARS)
  if (!task.check) throw new Error('This task has no check. Compare your work with the solution instead.')
  if (!output.trim()) return { pass: false, say: 'Paste what the check command printed, then check again.', missing: [], lab }
  const missing = missingExpected(task.check.expect, output)
  task.lastOutput = output
  if (!missing.length) {
    task.status = 'done'
    saveLab(lab)
    return { pass: true, say: 'Done: the output shows what the task asked for.', missing, lab }
  }
  saveLab(lab)
  const list = missing.map((m) => `“${m}”`).join(', ')
  return { pass: false, say: `Not yet: the output should contain ${list}, and it doesn’t. Fix it and run the check again, or open the hint.`, missing, lab }
}

/** Mark a task missed and bring the notes behind it back in Study as due cards. */
export function missLabTask(labId: string, taskIndex: number): { lab: Lab; cards: number } {
  const { lab, task } = taskOf(labId, taskIndex)
  task.status = 'missed'
  saveLab(lab)
  const ids = [...new Set(task.steps.map((s) => s.sourceId).filter((x): x is string => !!x))]
  const res = teachMissed(ids)
  return { lab, cards: res.cards }
}

/* ---- Exam objectives and versions ---- */

const STOP = new Set(
  'the and for with from into onto that this these those your you are was were how what when use using used about over under within between their them its can will per via'.split(' ')
)

/** Content words for matching: lower case, 3+ letters, no stop words, plural "s" dropped. Pure. */
export function matchWords(text: string): string[] {
  const words = (text ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return [...new Set(words.filter((w) => w.length >= 3 && !STOP.has(w)).map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)))]
}

/** Whether text covers an objective: at least half of the objective's words appear in it. Pure. */
export function coversObjective(objective: string, text: string): boolean {
  const want = matchWords(objective)
  if (!want.length) return false
  const have = new Set(matchWords(text))
  return want.filter((w) => have.has(w)).length / want.length >= 0.5
}

const MAX_NOTES_PER_OBJECTIVE = 5

function projectLabs(project: string): Lab[] {
  const rows = getDb()
    .prepare(
      `SELECT l.id, l.item_id, l.json, l.created_at FROM labs l JOIN items i ON i.id = l.item_id
       WHERE i.status != 'trashed' AND i.project = ? ORDER BY l.created_at DESC`
    )
    .all(project) as LabRow[]
  return rows.map(rowToLab).filter((l): l is Lab => !!l)
}

const labTitle = (lab: Lab) => (getItem(lab.itemId)?.title ?? `Lab: ${lab.topic || lab.project || ''}`).trim()

/**
 * For each of the project's exam objectives: the labs and notes that cover it.
 * A lab made for that objective (its topic) always counts; otherwise words are
 * matched against the lab's topic, scenario and task titles, or a note's title
 * and text. No model is involved, so this is quick and repeatable.
 */
export function examCoverage(project: string): ObjectiveCoverage[] {
  const p = (project ?? '').trim()
  if (!p) return []
  const objectives = getProjectSettings(p).examObjectives ?? []
  if (!objectives.length) return []
  const labs = projectLabs(p).map((lab) => ({ lab, title: labTitle(lab), text: [lab.topic, lab.scenario, ...lab.tasks.map((t) => t.title)].join(' ') }))
  const notes = listItems({ project: p })
    .filter((n) => n.status !== 'trashed' && !NOT_SOURCES.has(n.kind))
    .map((n) => ({ id: n.id, title: n.title, text: `${n.title} ${(n.body ?? '').slice(0, 4000)}` }))
  return objectives.map((objective) => ({
    objective,
    labs: labs
      .filter((l) => l.lab.topic.trim().toLowerCase() === objective.toLowerCase() || coversObjective(objective, l.text))
      .map((l) => ({ id: l.lab.id, title: l.title })),
    notes: notes
      .filter((n) => coversObjective(objective, n.text))
      .slice(0, MAX_NOTES_PER_OBJECTIVE)
      .map((n) => ({ id: n.id, title: n.title })),
  }))
}

/**
 * Labs made for another exam version, and doc pages saved for another version,
 * so the learner can redo or replace them after changing the exam version.
 * Labs made before any version was set, and pages marked "version unknown", are
 * left out: there's no version to compare.
 */
export function versionLeftovers(project: string): VersionLeftovers {
  const p = (project ?? '').trim()
  const examVersion = p ? getProjectSettings(p).examVersion ?? null : null
  if (!p || !examVersion) return { examVersion, labs: [], notes: [] }
  const labs = projectLabs(p)
    .filter((l) => l.examVersion && !sameVersion(l.examVersion, examVersion))
    .map((l) => ({ id: l.id, title: labTitle(l), version: l.examVersion ?? null }))
  const notes = listItems({ project: p }).flatMap((n) => {
    if (n.status === 'trashed') return []
    const v = noteDocVersion(n.body)
    return v && !sameVersion(v, examVersion) ? [{ id: n.id, title: n.title, version: v }] : []
  })
  return { examVersion, labs, notes }
}

/* ---- What to practise next (#469) ---- */

export const MAX_SUGGESTIONS = 3
/** Within this many days of the exam, redoing missed tasks ranks above new topics. */
export const EXAM_SOON_DAYS = 7

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * Suggest what to practise next, from the learner's own data and fixed rules
 * (no model), so every reason can be checked:
 *  - an exam objective with no lab, weighted by its Shaky and not-studied notes;
 *  - an objective with no matching notes: save docs first, never an ungrounded lab;
 *  - a lab with tasks the learner couldn't do, ranked first close to the exam;
 *  - a Shaky or not-studied note that no lab cites.
 * Never says "you're ready" and never predicts a score (same rule as readiness, #420).
 */
export function suggestLabs(project: string, now: Date = new Date()): LabSuggestions {
  const p = (project ?? '').trim()
  if (!p) return { suggestions: [], notice: 'Pick a project to get suggestions.' }
  const readiness = getProjectReadiness(p, now)
  const isSource = (id: string) => {
    const n = getItem(id)
    return !!n && n.status !== 'trashed' && !NOT_SOURCES.has(n.kind)
  }
  const shaky = new Set(readiness.shaky.map((n) => n.itemId).filter(isSource))
  const unstudied = new Set(readiness.unstudied.map((n) => n.itemId).filter(isSource))
  const soon = readiness.daysToExam !== null && readiness.daysToExam >= 0 && readiness.daysToExam <= EXAM_SOON_DAYS
  const examSoon =
    soon && readiness.daysToExam !== null ? (readiness.daysToExam === 0 ? 'your exam is today' : `your exam is in ${plural(readiness.daysToExam, 'day')}`) : ''
  const out: LabSuggestion[] = []

  const coverage = examCoverage(p)
  coverage.forEach((c, i) => {
    if (c.labs.length) return
    const order = -i / 100 // keeps the learner's objective order on ties
    if (!c.notes.length) {
      out.push({ kind: 'docs', title: c.objective, query: c.objective, score: 30 + order, reason: 'On your exam objectives, but no notes match it yet. Save some documentation first, then make a lab.' })
      return
    }
    const s = c.notes.filter((n) => shaky.has(n.id)).length
    const u = c.notes.filter((n) => unstudied.has(n.id)).length
    const why = s ? `, and ${s} of its notes ${s === 1 ? 'is' : 'are'} Shaky in Study` : u ? `, and ${u} of its notes ${u === 1 ? 'isn’t' : 'aren’t'} studied yet` : ''
    out.push({ kind: 'objective', title: c.objective, topic: c.objective, score: 50 + 10 * s + 5 * u + order, reason: `On your exam objectives with no lab yet${why}.` })
  })

  const labs = projectLabs(p)
  for (const lab of labs) {
    const missed = lab.tasks.filter((t) => t.status === 'missed').length
    if (!missed) continue
    out.push({
      kind: 'retry',
      title: labTitle(lab),
      labId: lab.id,
      score: 40 + 10 * missed + (soon ? 40 : 0),
      reason: `${plural(missed, 'task')} you couldn’t do last time${examSoon ? `, and ${examSoon}` : ''}. Try it again.`,
    })
  }

  const cited = new Set(labs.flatMap((l) => l.tasks.flatMap((t) => t.steps.map((st) => st.sourceId).filter((x): x is string => !!x))))
  const inObjective = new Set(coverage.flatMap((c) => (c.labs.length ? [] : c.notes.map((n) => n.id))))
  for (const [ids, label, score] of [
    [shaky, 'Shaky in Study', 35],
    [unstudied, 'Not studied yet', 25],
  ] as const) {
    for (const id of ids) {
      if (cited.has(id) || inObjective.has(id)) continue
      const title = getItem(id)?.title ?? ''
      if (!title) continue
      out.push({ kind: 'weak-note', title, topic: title, score, reason: `${label}, and no lab covers this note.` })
    }
  }

  const seen = new Set<string>()
  const suggestions = out
    .sort((a, b) => b.score - a.score)
    .filter((s) => {
      const key = `${s.kind === 'docs' ? 'd' : 't'}:${s.title.toLowerCase()}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, MAX_SUGGESTIONS)
    .map((s) => ({ ...s, score: Math.round(s.score) }))
  if (suggestions.length) return { suggestions }
  const hasNotes = listItems({ project: p }).some((n) => n.status !== 'trashed' && !NOT_SOURCES.has(n.kind))
  const settings = getProjectSettings(p)
  return {
    suggestions: [],
    notice: !hasNotes
      ? `Add notes to ${p} first: labs are made from your notes.`
      : !(settings.examObjectives ?? []).length
        ? 'Nothing stands out yet. Paste your exam’s objectives to see which have no lab, or study a few notes so Vault can spot weak ones.'
        : 'Every objective has a lab and nothing is marked missed or weak. Redo a lab at exam pace, or study more notes.',
  }
}
