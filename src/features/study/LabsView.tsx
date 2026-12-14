import { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Link,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import ScienceIcon from '@mui/icons-material/Science'
import TimerIcon from '@mui/icons-material/Timer'
import TipsAndUpdatesIcon from '@mui/icons-material/TipsAndUpdates'
import type { Lab, LabStep, LabSuggestions, LabSummary, LabTask, ObjectiveCoverage, VersionLeftovers } from '../../../electron/types'
import { ProjectSelect } from '../ProjectSelect'
import { DocsSearchDialog, listDocsServers } from '../docs/DocsSearchDialog'

export interface LabsViewProps {
  project: string
  onProjectChange: (project: string) => void
  onOpenNote?: (id: string) => void
}

const sameVersion = (a?: string | null, b?: string | null) => {
  const n = (v?: string | null) => (v ?? '').trim().toLowerCase().replace(/^v/, '').replace(/(\.0)+$/, '')
  return !!n(a) && n(a) === n(b)
}

/** What the exam runs on (#464), entered by the user from the official exam page. */
export function ExamVersionControl({ project, onChange }: { project: string; onChange?: (product: string | null, version: string | null) => void }) {
  const [product, setProduct] = useState('')
  const [version, setVersion] = useState('')
  const [saved, setSaved] = useState<{ product: string; version: string }>({ product: '', version: '' })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setProduct('')
    setVersion('')
    setSaved({ product: '', version: '' })
    const get = window.lkv?.projects?.getSettings
    if (!project || !get) return
    get(project)
      .then((s) => {
        if (!alive) return
        const next = { product: s?.examProduct ?? '', version: s?.examVersion ?? '' }
        setProduct(next.product)
        setVersion(next.version)
        setSaved(next)
        onChange?.(s?.examProduct ?? null, s?.examVersion ?? null)
      })
      .catch(() => {
        /* no settings yet */
      })
    return () => {
      alive = false
    }
    // onChange is a callback from the parent; reloading on its identity would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project])

  if (!project) return null
  const dirty = product.trim() !== saved.product || version.trim() !== saved.version
  const save = async () => {
    setError(null)
    try {
      const s = await window.lkv.projects.setExamVersion(project, product.trim() || null, version.trim() || null)
      const next = { product: s.examProduct ?? '', version: s.examVersion ?? '' }
      setSaved(next)
      setProduct(next.product)
      setVersion(next.version)
      onChange?.(s.examProduct ?? null, s.examVersion ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'flex-start', flexWrap: 'wrap' }} data-testid="exam-version">
      <TextField size="small" label="Exam product" placeholder="Kubernetes" value={product} onChange={(e) => setProduct(e.target.value)} sx={{ width: 170 }} />
      <TextField
        size="small"
        label="Exam version"
        placeholder="v1.33"
        value={version}
        onChange={(e) => setVersion(e.target.value)}
        helperText="From the official exam page"
        sx={{ width: 170 }}
      />
      <Button size="small" variant="outlined" disabled={!dirty} onClick={() => void save()} sx={{ mt: 0.5 }}>
        Save
      </Button>
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  )
}

function useCountdown(minutes: number, startedAt: number | null): string | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (startedAt === null) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [startedAt])
  if (startedAt === null) return null
  const left = Math.max(0, Math.round(minutes * 60 - (now - startedAt) / 1000))
  if (left === 0) return 'Time’s up'
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`
}

const STATUS_LABEL: Record<LabTask['status'], string> = { todo: 'To do', done: 'Done', missed: 'Missed' }

function StepLine({ step, examVersion, onOpenNote, onSearchDocs }: { step: LabStep; examVersion: string | null; onOpenNote?: (id: string) => void; onSearchDocs?: () => void }) {
  const otherVersion = step.noteVersion && examVersion && !sameVersion(step.noteVersion, examVersion)
  return (
    <Box component="li" sx={{ mb: 1 }}>
      <Typography component="code" variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-word' }}>
        {step.text}
      </Typography>
      <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', mt: 0.25 }}>
        {step.sourceId ? (
          <Chip size="small" variant="outlined" label={step.sourceTitle ?? 'Your note'} onClick={onOpenNote ? () => onOpenNote(step.sourceId!) : undefined} />
        ) : (
          <>
            <Chip size="small" color="warning" label="Not in your notes" />
            {onSearchDocs && (
              <Link component="button" variant="body2" onClick={onSearchDocs}>
                Search the docs
              </Link>
            )}
          </>
        )}
        {otherVersion && (
          <Typography variant="caption" color="warning.main">
            From {step.noteVersion} docs; your exam is {examVersion}
          </Typography>
        )}
      </Stack>
    </Box>
  )
}

function TaskCard({
  lab,
  index,
  onLab,
  onOpenNote,
  onSearchDocs,
}: {
  lab: Lab
  index: number
  onLab: (lab: Lab) => void
  onOpenNote?: (id: string) => void
  onSearchDocs?: (query: string) => void
}) {
  const task = lab.tasks[index]
  const [hint, setHint] = useState(false)
  const [solution, setSolution] = useState(false)
  const [output, setOutput] = useState(task.lastOutput ?? '')
  const [result, setResult] = useState<{ pass: boolean; say: string } | null>(null)
  const [missedSay, setMissedSay] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const check = async () => {
    setError(null)
    try {
      const r = await window.lkv.labs.check({ labId: lab.id, taskIndex: index, output })
      setResult({ pass: r.pass, say: r.say })
      onLab(r.lab)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const miss = async () => {
    setError(null)
    try {
      const r = await window.lkv.labs.miss(lab.id, index)
      setMissedSay(r.cards ? `The notes behind this task are back in Study: ${r.cards} card${r.cards === 1 ? '' : 's'} due now.` : 'Marked as missed. No note covers this task yet.')
      setSolution(true)
      onLab(r.lab)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <Card variant="outlined" data-testid={`lab-task-${index}`}>
      <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600, flex: 1 }}>
            {index + 1}. {task.title}
          </Typography>
          <Chip size="small" label={STATUS_LABEL[task.status]} color={task.status === 'done' ? 'success' : task.status === 'missed' ? 'warning' : 'default'} />
        </Stack>
        <Stack direction="row" spacing={1}>
          {task.hint && (
            <Button size="small" onClick={() => setHint((v) => !v)}>
              {hint ? 'Hide hint' : 'Show hint'}
            </Button>
          )}
          <Button size="small" onClick={() => setSolution((v) => !v)}>
            {solution ? 'Hide solution' : 'Show solution'}
          </Button>
          {task.status !== 'missed' && task.status !== 'done' && (
            <Button size="small" color="warning" onClick={() => void miss()}>
              I couldn’t do it
            </Button>
          )}
        </Stack>
        {hint && task.hint && <Alert severity="info">{task.hint}</Alert>}
        {solution && (
          <Box component="ol" sx={{ pl: 3, my: 0 }} aria-label="Solution steps">
            {task.steps.map((s, i) => (
              <StepLine key={i} step={s} examVersion={lab.examVersion ?? null} onOpenNote={onOpenNote} onSearchDocs={onSearchDocs ? () => onSearchDocs(s.text || task.title) : undefined} />
            ))}
          </Box>
        )}
        {task.check ? (
          <>
            <Typography variant="body2">
              Check: run{' '}
              <Typography component="code" variant="body2" sx={{ fontFamily: 'monospace' }}>
                {task.check.command}
              </Typography>{' '}
              and paste what it prints.
            </Typography>
            <TextField
              size="small"
              multiline
              minRows={2}
              label="Output"
              value={output}
              onChange={(e) => setOutput(e.target.value)}
              slotProps={{ htmlInput: { style: { fontFamily: 'monospace' } } }}
            />
            <Box>
              <Button size="small" variant="contained" disabled={!output.trim()} onClick={() => void check()}>
                Check
              </Button>
            </Box>
          </>
        ) : (
          <Typography variant="body2" color="text.secondary">
            No check for this task. Compare your work with the solution.
          </Typography>
        )}
        {result && <Alert severity={result.pass ? 'success' : 'warning'}>{result.say}</Alert>}
        {missedSay && <Alert severity="info">{missedSay}</Alert>}
        {error && <Alert severity="error">{error}</Alert>}
      </CardContent>
    </Card>
  )
}

/**
 * The exam's public objectives (#464), pasted by the learner, with the labs and
 * notes that cover each one. An objective with no lab offers to make one for it.
 */
export function ObjectivesPanel({
  project,
  refreshKey,
  busy,
  onMakeLab,
  onOpenLab,
  onOpenNote,
}: {
  project: string
  refreshKey: number
  busy: boolean
  onMakeLab: (topic: string) => void
  onOpenLab: (id: string) => void
  onOpenNote?: (id: string) => void
}) {
  const [coverage, setCoverage] = useState<ObjectiveCoverage[] | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setCoverage(null)
    if (!project || !window.lkv?.labs?.coverage) return
    window.lkv.labs
      .coverage(project)
      .then((c) => {
        if (alive) setCoverage(c)
      })
      .catch(() => {
        if (alive) setCoverage([])
      })
    return () => {
      alive = false
    }
  }, [project, refreshKey])

  if (!project || coverage === null) return null
  const save = async () => {
    setError(null)
    try {
      await window.lkv.projects.setExamObjectives(project, draft)
      setEditing(false)
      setCoverage(await window.lkv.labs.coverage(project))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const startEdit = () => {
    setDraft(coverage.map((c) => c.objective).join('\n'))
    setEditing(true)
  }
  const gaps = coverage.filter((c) => !c.labs.length).length
  return (
    <Card variant="outlined" data-testid="exam-objectives">
      <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600, flex: 1 }}>
            Exam objectives
          </Typography>
          {coverage.length > 0 && !editing && (
            <>
              <Typography variant="body2" color="text.secondary">
                {gaps ? `${gaps} of ${coverage.length} without a lab` : `All ${coverage.length} have a lab`}
              </Typography>
              <Button size="small" onClick={startEdit}>
                Edit
              </Button>
            </>
          )}
        </Stack>
        {editing || coverage.length === 0 ? (
          <>
            <Typography variant="body2" color="text.secondary">
              Paste the exam’s public objectives from its official page, one per line. Vault shows which ones have a lab and
              which have notes. It doesn’t look up or guess the objectives.
            </Typography>
            <TextField
              size="small"
              multiline
              minRows={3}
              label="Objectives, one per line"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <Stack direction="row" spacing={1}>
              <Button size="small" variant="outlined" disabled={!editing && !draft.trim()} onClick={() => void save()}>
                Save objectives
              </Button>
              {editing && (
                <Button size="small" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              )}
            </Stack>
          </>
        ) : (
          <List dense aria-label="Exam objectives" disablePadding>
            {coverage.map((c) => (
              <Box component="li" key={c.objective} sx={{ listStyle: 'none', py: 0.5 }}>
                <Typography variant="body2">{c.objective}</Typography>
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center', mt: 0.25 }}>
                  {c.labs.map((l) => (
                    <Chip key={l.id} size="small" color="success" variant="outlined" label={l.title} onClick={() => onOpenLab(l.id)} />
                  ))}
                  {!c.labs.length && (
                    <>
                      <Chip size="small" color="warning" label="No lab yet" />
                      <Button size="small" disabled={busy} onClick={() => onMakeLab(c.objective)}>
                        Make a lab
                      </Button>
                    </>
                  )}
                  {c.notes.length ? (
                    c.notes.map((n) => <Chip key={n.id} size="small" variant="outlined" label={n.title} onClick={onOpenNote ? () => onOpenNote(n.id) : undefined} />)
                  ) : (
                    <Typography variant="caption" color="text.secondary">
                      No notes match
                    </Typography>
                  )}
                </Stack>
              </Box>
            ))}
          </List>
        )}
        {error && <Alert severity="error">{error}</Alert>}
      </CardContent>
    </Card>
  )
}

/** What to practise next (#469): ranked by fixed rules from the learner's own data, each with its reason. */
function SuggestionsCard({
  result,
  busy,
  hasDocs,
  onMakeLab,
  onOpenLab,
  onSearchDocs,
  onClose,
}: {
  result: LabSuggestions
  busy: boolean
  hasDocs: boolean
  onMakeLab: (topic: string) => void
  onOpenLab: (id: string) => void
  onSearchDocs: (query: string) => void
  onClose: () => void
}) {
  return (
    <Card variant="outlined" data-testid="lab-suggestions">
      <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600, flex: 1 }}>
            What to practise next
          </Typography>
          <Button size="small" onClick={onClose}>
            Close
          </Button>
        </Stack>
        {result.notice && <Typography variant="body2">{result.notice}</Typography>}
        {result.suggestions.map((s, i) => (
          <Box key={`${s.kind}-${s.title}`} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <Box sx={{ flex: 1, minWidth: 220 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {i + 1}. {s.title}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {s.reason}
              </Typography>
            </Box>
            {s.kind === 'retry' && s.labId && (
              <Button size="small" variant="outlined" onClick={() => onOpenLab(s.labId!)}>
                Open the lab
              </Button>
            )}
            {(s.kind === 'objective' || s.kind === 'weak-note') && s.topic && (
              <Button size="small" variant="outlined" disabled={busy} onClick={() => onMakeLab(s.topic!)}>
                Make this lab
              </Button>
            )}
            {s.kind === 'docs' &&
              (hasDocs ? (
                <Button size="small" variant="outlined" onClick={() => onSearchDocs(s.query ?? s.title)}>
                  Search the docs
                </Button>
              ) : (
                <Typography variant="caption" color="text.secondary" sx={{ maxWidth: 220 }}>
                  Turn on doc search in Plugins → MCP connections to look this up.
                </Typography>
              ))}
          </Box>
        ))}
      </CardContent>
    </Card>
  )
}

/** Labs and saved doc pages for another exam version (#464), listed after the version changes. */
function VersionLeftoversNotice({ leftovers, onOpenLab, onOpenNote }: { leftovers: VersionLeftovers | null; onOpenLab: (id: string) => void; onOpenNote?: (id: string) => void }) {
  if (!leftovers || (!leftovers.labs.length && !leftovers.notes.length)) return null
  return (
    <Alert severity="warning" data-testid="version-leftovers">
      <Typography variant="body2" sx={{ mb: 0.5 }}>
        Your exam is {leftovers.examVersion}. These were made for another version; redo the labs and check the pages before
        relying on them.
      </Typography>
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
        {leftovers.labs.map((l) => (
          <Chip key={l.id} size="small" label={`${l.title} · ${l.version}`} onClick={() => onOpenLab(l.id)} />
        ))}
        {leftovers.notes.map((n) => (
          <Chip key={n.id} size="small" variant="outlined" label={`${n.title} · ${n.version} docs`} onClick={onOpenNote ? () => onOpenNote(n.id) : undefined} />
        ))}
      </Stack>
    </Alert>
  )
}

/**
 * Hands-on labs (#464): practice tasks for exams you take on a live system,
 * made from a project's notes. Every solution step cites a note or says "Not in
 * your notes". You work on your own practice system; Vault never runs commands.
 */
export function LabsView({ project, onProjectChange, onOpenNote }: LabsViewProps) {
  const [labs, setLabs] = useState<LabSummary[]>([])
  const [lab, setLab] = useState<Lab | null>(null)
  const [topic, setTopic] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ severity: 'info' | 'warning' | 'error'; text: string } | null>(null)
  const [exam, setExam] = useState<{ product: string | null; version: string | null }>({ product: null, version: null })
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [docsQuery, setDocsQuery] = useState<string | null>(null)
  const [hasDocs, setHasDocs] = useState(false)
  const [coverageKey, setCoverageKey] = useState(0)
  const [leftovers, setLeftovers] = useState<VersionLeftovers | null>(null)
  const [suggestions, setSuggestions] = useState<LabSuggestions | null>(null)
  const countdown = useCountdown(lab?.minutes ?? 0, startedAt)

  const refresh = useCallback(async () => {
    if (!project || !window.lkv?.labs?.list) return setLabs([])
    try {
      setLabs(await window.lkv.labs.list(project))
    } catch {
      setLabs([])
    }
  }, [project])

  useEffect(() => {
    setLab(null)
    setNotice(null)
    setSuggestions(null)
    void refresh()
  }, [refresh])
  const suggest = async () => {
    setNotice(null)
    try {
      setSuggestions(await window.lkv.labs.suggest(project))
    } catch (e) {
      setNotice({ severity: 'error', text: e instanceof Error ? e.message : String(e) })
    }
  }
  useEffect(() => {
    void listDocsServers().then((s) => setHasDocs(s.length > 0))
  }, [])
  const loadLeftovers = useCallback(async () => {
    if (!project || !window.lkv?.labs?.versionLeftovers) return setLeftovers(null)
    try {
      setLeftovers(await window.lkv.labs.versionLeftovers(project))
    } catch {
      setLeftovers(null)
    }
  }, [project])
  useEffect(() => {
    void loadLeftovers()
  }, [loadLeftovers, exam.version])

  const make = async (forTopic = topic) => {
    setBusy(true)
    setNotice(null)
    try {
      const r = await window.lkv.labs.generate({ project, topic: forTopic.trim() || undefined })
      if (r.lab) {
        setLab(r.lab)
        setStartedAt(null)
        if (r.notice) setNotice({ severity: 'info', text: r.notice })
        void refresh()
        setCoverageKey((k) => k + 1)
        setSuggestions(null)
      } else setNotice({ severity: 'warning', text: r.notice ?? 'Couldn’t make a lab from these notes.' })
    } catch (e) {
      setNotice({ severity: 'error', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }
  const open = async (id: string) => {
    const l = await window.lkv.labs.get(id)
    if (l) {
      setLab(l)
      setStartedAt(null)
      setNotice(null)
    }
  }
  const onLab = (next: Lab) => {
    setLab(next)
    void refresh()
  }
  const back = () => {
    setLab(null)
    setCoverageKey((k) => k + 1)
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, p: 1.5 }} data-testid="labs-view">
      <Stack direction="row" spacing={2} useFlexGap sx={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <ProjectSelect value={project} onChange={onProjectChange} label="Course or exam (project)" />
        <ExamVersionControl project={project} onChange={(product, version) => setExam({ product, version })} />
      </Stack>
      <Typography variant="body2" color="text.secondary">
        Practice for exams you take on a live system, such as CKA or RHCSA. You do the tasks on your own practice system
        (kind, minikube, a VM). Vault never runs commands: you paste what a check prints and Vault compares it.
      </Typography>
      {!project ? (
        <Typography variant="body2">Pick a project to make a lab from its notes.</Typography>
      ) : (
        <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <TextField size="small" label="Topic (optional)" placeholder="Services and networking" value={topic} onChange={(e) => setTopic(e.target.value)} sx={{ minWidth: 260 }} />
          <Button variant="contained" startIcon={busy ? <CircularProgress size={16} /> : <ScienceIcon />} disabled={busy} onClick={() => void make()}>
            {busy ? 'Making a lab…' : 'Make a lab'}
          </Button>
          <Button startIcon={<TipsAndUpdatesIcon />} disabled={busy} onClick={() => void suggest()}>
            Suggest a lab
          </Button>
        </Stack>
      )}
      {notice && <Alert severity={notice.severity}>{notice.text}</Alert>}
      {!lab && suggestions && (
        <SuggestionsCard
          result={suggestions}
          busy={busy}
          hasDocs={hasDocs}
          onMakeLab={(t) => {
            setTopic(t)
            void make(t)
          }}
          onOpenLab={(id) => void open(id)}
          onSearchDocs={(q) => setDocsQuery(q)}
          onClose={() => setSuggestions(null)}
        />
      )}
      {!lab && <VersionLeftoversNotice leftovers={leftovers} onOpenLab={(id) => void open(id)} onOpenNote={onOpenNote} />}
      {!lab && project && (
        <ObjectivesPanel
          project={project}
          refreshKey={coverageKey}
          busy={busy}
          onMakeLab={(t) => {
            setTopic(t)
            void make(t)
          }}
          onOpenLab={(id) => void open(id)}
          onOpenNote={onOpenNote}
        />
      )}

      {lab ? (
        <Stack spacing={1.5} data-testid="lab-open">
          <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Button size="small" onClick={back}>
              ← All labs
            </Button>
            <Typography variant="h6" sx={{ flex: 1 }}>
              {lab.topic ? `Lab: ${lab.topic}` : `Lab: ${lab.project ?? ''}`}
            </Typography>
            {[lab.examProduct, lab.examVersion].some(Boolean) && <Chip size="small" label={[lab.examProduct, lab.examVersion].filter(Boolean).join(' ')} />}
            <Button size="small" startIcon={<TimerIcon />} onClick={() => setStartedAt(startedAt === null ? Date.now() : null)}>
              {startedAt === null ? `Start ${lab.minutes}-minute timer` : 'Stop timer'}
            </Button>
            {countdown && (
              <Typography variant="body2" aria-live="polite" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                {countdown}
              </Typography>
            )}
          </Stack>
          <Typography variant="body1">{lab.scenario}</Typography>
          {lab.tasks.map((_t, i) => (
            <TaskCard key={`${lab.id}-${i}`} lab={lab} index={i} onLab={onLab} onOpenNote={onOpenNote} onSearchDocs={hasDocs ? (q) => setDocsQuery(q) : undefined} />
          ))}
          <Box>
            <Button size="small" onClick={() => onOpenNote?.(lab.itemId)} disabled={!onOpenNote}>
              Open the lab note
            </Button>
          </Box>
        </Stack>
      ) : (
        project &&
        (labs.length ? (
          <List dense aria-label="Labs">
            {labs.map((l) => (
              <ListItemButton key={l.id} onClick={() => void open(l.id)}>
                <ListItemText primary={l.title} secondary={`${l.done} of ${l.total} tasks done · ${new Date(l.createdAt).toLocaleDateString()}`} />
              </ListItemButton>
            ))}
          </List>
        ) : (
          <Typography variant="body2" color="text.secondary">
            No labs for this project yet.
          </Typography>
        ))
      )}
      <DocsSearchDialog
        open={docsQuery !== null}
        onClose={() => setDocsQuery(null)}
        initialQuery={docsQuery ?? ''}
        project={project}
        initialProduct={(lab?.examProduct ?? exam.product) || undefined}
        examVersion={(lab?.examVersion ?? exam.version) || undefined}
      />
    </Box>
  )
}
