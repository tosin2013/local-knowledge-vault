import { useState } from 'react'
import { Alert, Box, Button, Chip, Stack, TextField, Typography } from '@mui/material'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import RecordVoiceOverIcon from '@mui/icons-material/RecordVoiceOver'
import type { ExplainBackFeedback } from '../../../electron/types'
import { MicButton } from './MicButton'

/** What Vault asks (#416); matches `explainPrompt` in the main process. */
export function explainPromptText(title: string): string {
  return `Explain “${title}” in your own words. I’ll tell you what you covered, what’s missing and anything that’s off.`
}

/** Covered / to fix / missing, as short lists. */
export function ExplainBackResult({ feedback, onOpenNote }: { feedback: ExplainBackFeedback; onOpenNote?: (id: string) => void }) {
  const section = (label: string, items: string[], color: 'success.main' | 'error.main' | 'warning.main', testId: string) =>
    items.length > 0 && (
      <Box data-testid={testId}>
        <Typography variant="caption" sx={{ color, fontWeight: 600 }}>
          {label}
        </Typography>
        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
          {items.map((x, i) => (
            <Typography component="li" variant="body2" key={i}>
              {x}
            </Typography>
          ))}
        </Box>
      </Box>
    )
  return (
    <Stack spacing={1} data-testid="explain-back-result">
      {feedback.notice && (
        <Alert severity="info" icon={false}>
          {feedback.notice}
        </Alert>
      )}
      {feedback.notFound || feedback.retry ? (
        <Typography variant="body2">{feedback.say}</Typography>
      ) : (
        <>
          {section('You covered', feedback.covered, 'success.main', 'explain-covered')}
          {section('To fix', feedback.wrong, 'error.main', 'explain-wrong')}
          {section('You left out', feedback.missing, 'warning.main', 'explain-missing')}
          {!feedback.covered.length && !feedback.wrong.length && !feedback.missing.length && (
            <Typography variant="body2">{feedback.say}</Typography>
          )}
        </>
      )}
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
        {feedback.citations.map((c) => (
          <Chip
            key={c.id}
            size="small"
            color="primary"
            variant="outlined"
            icon={<OpenInNewIcon fontSize="small" />}
            label={`Source: ${c.title}`}
            onClick={onOpenNote ? () => onOpenNote(c.id) : undefined}
            aria-label={`Open note ${c.title}`}
          />
        ))}
      </Stack>
    </Stack>
  )
}

export interface ExplainBackProps {
  itemId: string
  title: string
  /** e.g. the Study card's question, to keep the feedback on topic. */
  focus: string
  onOpenNote?: (id: string) => void
  /** Read a line aloud (when spoken replies are on). */
  talk: (text: string) => void
}

/**
 * "Explain it back" (#416) in Study: explain the card's note in your own words
 * (typed, or held mic), then see what you covered, what's off and what's
 * missing, grounded in that note.
 */
export function ExplainBack({ itemId, title, focus, onOpenNote, talk }: ExplainBackProps) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [checking, setChecking] = useState(false)
  const [feedback, setFeedback] = useState<ExplainBackFeedback | null>(null)
  const [error, setError] = useState<string | null>(null)
  const explain = window.lkv?.teach?.explain
  if (!explain) return null

  const begin = () => {
    setOpen(true)
    setFeedback(null)
    talk(explainPromptText(title))
  }
  const check = async () => {
    setChecking(true)
    setError(null)
    try {
      const fb = await explain({ itemId, attempt: text, focus })
      setFeedback(fb)
      talk(fb.say)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setChecking(false)
    }
  }

  if (!open) {
    return (
      <Button size="small" startIcon={<RecordVoiceOverIcon fontSize="small" />} onClick={begin}>
        Explain it back
      </Button>
    )
  }
  return (
    <Box data-testid="explain-back" sx={{ flexBasis: '100%', border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }}>
      <Typography variant="body2" sx={{ mb: 1 }}>
        {explainPromptText(title)}
      </Typography>
      <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'flex-start' }}>
        <TextField
          fullWidth
          multiline
          minRows={2}
          size="small"
          label="Your explanation"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <MicButton
          label="Hold to explain out loud"
          disabled={checking}
          onTranscript={(t) => setText((prev) => (prev.trim() ? `${prev.trim()} ${t}` : t))}
        />
      </Stack>
      <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
        <Button size="small" variant="contained" disabled={checking || !text.trim()} onClick={() => void check()}>
          {checking ? 'Checking against your note…' : 'Check my explanation'}
        </Button>
        <Button size="small" onClick={() => setOpen(false)}>
          Close
        </Button>
      </Stack>
      {error && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {error}
        </Alert>
      )}
      {feedback && (
        <Box sx={{ mt: 1.5 }}>
          <ExplainBackResult feedback={feedback} onOpenNote={onOpenNote} />
        </Box>
      )}
    </Box>
  )
}
