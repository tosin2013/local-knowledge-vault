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
import type { Lab, LabStep, LabSummary, LabTask } from '../../../electron/types'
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
    void refresh()
  }, [refresh])
  useEffect(() => {
    void listDocsServers().then((s) => setHasDocs(s.length > 0))
  }, [])

  const make = async () => {
    setBusy(true)
    setNotice(null)
    try {
      const r = await window.lkv.labs.generate({ project, topic: topic.trim() || undefined })
      if (r.lab) {
        setLab(r.lab)
        setStartedAt(null)
        if (r.notice) setNotice({ severity: 'info', text: r.notice })
        void refresh()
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
        </Stack>
      )}
      {notice && <Alert severity={notice.severity}>{notice.text}</Alert>}

      {lab ? (
        <Stack spacing={1.5} data-testid="lab-open">
          <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Button size="small" onClick={() => setLab(null)}>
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
