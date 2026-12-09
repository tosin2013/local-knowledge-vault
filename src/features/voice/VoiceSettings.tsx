import { useEffect, useRef, useState } from 'react'
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Divider,
  FormControl,
  FormControlLabel,
  InputLabel,
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material'
import type { PiperStatus, VoicePullProgress, VoiceStatus } from '../../../electron/types'
import { speakText, systemVoiceNames } from './audio'
import { chooseVoiceProvider, useVoice } from './useVoice'

/** Listening models don't belong in the speech list, nor voices in the listening list (#453). */
const SPEECH_IN = /whisper|transcri|speech-to-text|\bstt\b|\basr\b|parakeet|lfm\d*-audio|voxtral/i
const SPEECH_OUT = /\btts\b|tts-|-tts|text-to-speech|kokoro|phonon|piper|orpheus/i

const KOKORO_LANG: Record<string, string> = {
  a: 'American English',
  b: 'British English',
  e: 'Spanish',
  f: 'French',
  h: 'Hindi',
  i: 'Italian',
  j: 'Japanese',
  p: 'Portuguese',
  z: 'Chinese',
}

/** "af_heart" → "af_heart (American English, female)": Kokoro names say the accent and voice (#455). */
export function voiceLabel(name: string): string {
  const m = /^([abefhijpz])([fm])_/.exec(name)
  return m ? `${name} (${KOKORO_LANG[m[1]]}, ${m[2] === 'f' ? 'female' : 'male'})` : name
}

const TEST_LINE = 'Hi! This is the voice Vault will use when you study out loud.'

/** Megabytes, rounded, for download sizes. */
function mb(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1_000_000))} MB`
}

/** "provider:Zoey" / "system:Samantha" / "provider:" (the model's default voice) / "piper:en_US-ljspeech-medium". */
function voiceKey(output: string, name: string): string {
  return `${output}:${name}`
}

/**
 * A model name: pick one the provider lists, or type one (#453). Saved when an
 * option is picked, or typed text is confirmed with Enter or by leaving the
 * field. Never picks an option on its own.
 */
function ModelField({ label, value, options, onCommit }: { label: string; value: string; options: string[]; onCommit: (v: string) => void }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const commit = (v: string) => {
    const next = v.trim()
    if (next && next !== value) onCommit(next)
    else setText(value)
  }
  return (
    <Autocomplete
      freeSolo
      size="small"
      sx={{ maxWidth: 360 }}
      options={options}
      value={value}
      inputValue={text}
      onInputChange={(_e, v, reason) => {
        if (reason === 'input' || reason === 'clear') setText(v)
      }}
      onChange={(_e, v) => commit(typeof v === 'string' ? v : '')}
      renderInput={(params) => <TextField {...params} label={label} onBlur={() => commit(text)} />}
    />
  )
}

/**
 * Settings → Voice (#413): turn voice study on or off, spoken replies, which
 * provider serves speech, the voice, a test button, and downloads for Ollama's
 * speech models with a progress bar.
 */
export function VoiceSettings({ autoFocus }: { autoFocus?: boolean } = {}) {
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (autoFocus) rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [autoFocus])
  const voice = useVoice()
  const [systemVoices, setSystemVoices] = useState<string[]>(() => systemVoiceNames())
  const [pulls, setPulls] = useState<Record<string, VoicePullProgress>>({})
  const [notice, setNotice] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
    if (!synth) return
    const onChange = () => setSystemVoices(systemVoiceNames())
    synth.addEventListener?.('voiceschanged', onChange)
    return () => synth.removeEventListener?.('voiceschanged', onChange)
  }, [])

  useEffect(() => {
    if (voice.settings.enabled) void voice.refresh()
  }, [voice.settings.enabled, voice.refresh])

  useEffect(() => {
    const on = window.lkv?.voice?.onPullProgress
    if (!on) return
    return on((p) => setPulls((prev) => ({ ...prev, [p.model]: p })))
  }, [])

  if (!window.lkv?.voice) return null
  const { settings, status } = voice
  const isOllama = (id: string) => status?.providers.find((p) => p.id === id)?.ollama ?? id === 'ollama'
  // Listening and speaking may use different providers (#455).
  const splitProviders = !!status?.speechProviderId && status.speechProviderId !== status.providerId
  const speechLabel = status?.speechProviderLabel ?? status?.providerLabel ?? 'Provider'
  const speechOllama = status?.speechOllama ?? status?.ollama ?? false
  const speechModels = status?.speechModels ?? (splitProviders ? [] : (status?.models ?? []))

  const downloadPiper = async (voiceId: string) => {
    const key = `piper:${voiceId}`
    setPulls((prev) => ({ ...prev, [key]: { model: key, status: 'starting' } }))
    const end = await window.lkv.voice.piperDownload(voiceId)
    setPulls((prev) => ({ ...prev, [key]: end }))
    // Saving the voice also refreshes the status, so the new voice shows as ready.
    if (!end.error) await voice.update({ piperVoice: voiceId })
  }

  const download = async (model: string) => {
    setPulls((prev) => ({ ...prev, [model]: { model, status: 'starting' } }))
    const end = await window.lkv.voice.pull(model)
    setPulls((prev) => ({ ...prev, [model]: end }))
    if (!end.error) await voice.refresh()
  }

  const test = async () => {
    setTesting(true)
    setNotice(null)
    await speakText(TEST_LINE, settings, status, (why) => setNotice(`That voice didn’t answer (${why}), so this is your computer’s voice.`)).done
    setTesting(false)
  }

  const piper: PiperStatus | undefined = status?.piper
  const piperVoices = (piper?.voices ?? []).filter((v) => v.installed && piper?.engineInstalled)
  const providerVoices = status?.canSpeak ? status.voices : []
  const options: { key: string; label: string }[] = [
    ...(status?.canSpeak ? [{ key: voiceKey('provider', ''), label: `${speechLabel} · default voice` }] : []),
    ...providerVoices.map((v) => ({ key: voiceKey('provider', v), label: `${speechLabel} · ${voiceLabel(v)}` })),
    ...piperVoices.map((v) => ({ key: voiceKey('piper', v.id), label: `Piper · ${v.label}` })),
    { key: voiceKey('system', ''), label: 'This computer · default voice' },
    ...systemVoices.map((v) => ({ key: voiceKey('system', v), label: `This computer · ${v}` })),
  ]
  // What actually speaks: phonon when it can, else Piper when it's downloaded (#415), else the system voices.
  const piperSpeaks = !!piper?.ready && (settings.output === 'piper' || (settings.output === 'provider' && !status?.canSpeak))
  let current = piperSpeaks
    ? voiceKey('piper', piper!.voice)
    : voiceKey(status?.canSpeak ? settings.output : 'system', settings.output === 'system' || status?.canSpeak ? settings.voice : '')
  if (!options.some((o) => o.key === current)) {
    // A saved voice the list doesn't offer (yet): keep it visible rather than silently swap it.
    options.push({ key: current, label: `${current.startsWith('provider') ? speechLabel : 'This computer'} · ${settings.voice || 'default voice'}` })
  }

  const pullRow = (model: string) => {
    const p = pulls[model]
    const pct = p?.total ? Math.round(((p.completed ?? 0) / p.total) * 100) : null
    const busy = !!p && !p.done
    return (
      <Box key={model} sx={{ mt: 0.5 }}>
        <Button size="small" variant="outlined" disabled={busy} onClick={() => void download(model)}>
          {busy ? `Downloading ${model}…` : `Download ${model}`}
        </Button>
        {busy && (
          <LinearProgress
            sx={{ mt: 0.5, maxWidth: 360 }}
            variant={pct == null ? 'indeterminate' : 'determinate'}
            value={pct ?? 0}
            aria-label={`Downloading ${model}`}
          />
        )}
        {busy && (
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {p!.status}
            {pct != null ? ` · ${pct}%` : ''}
          </Typography>
        )}
        {p?.error && (
          <Typography variant="caption" color="error" sx={{ display: 'block' }}>
            {p.error}
          </Typography>
        )}
      </Box>
    )
  }

  /** Piper (#415): an optional local voice, downloaded only when asked. */
  const piperSection = (p: PiperStatus, s: VoiceStatus) => (
    <Box sx={{ mt: 1.5 }} data-testid="piper-voice">
      <Typography variant="body2">Local voice (Piper, optional)</Typography>
      <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
        A natural voice that runs on this computer, used when {s.speechProviderLabel ?? s.providerLabel} can’t speak.
        Nothing downloads until you press the button.
      </Typography>
      {!p.supported ? (
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
          {p.note}
        </Typography>
      ) : (
        <>
          {p.voices.map((v) => {
            const key = `piper:${v.id}`
            const pull = pulls[key]
            const busy = !!pull && !pull.done
            const pct = pull?.total ? Math.round(((pull.completed ?? 0) / pull.total) * 100) : null
            const have = v.installed && p.engineInstalled
            const size = v.sizeBytes + (p.engineInstalled ? 0 : p.engineBytes)
            return (
              <Box key={v.id} sx={{ mt: 0.75 }}>
                <Typography variant="body2">
                  {v.label}
                  {have ? (p.voice === v.id ? ' · in use' : ' · downloaded') : ''}
                </Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                  Voice license: {v.license}
                </Typography>
                {!have && (
                  <Button size="small" variant="outlined" sx={{ mt: 0.5 }} disabled={busy} onClick={() => void downloadPiper(v.id)}>
                    {busy ? 'Downloading…' : `Download${p.engineInstalled ? '' : ' Piper and'} this voice (${mb(size)})`}
                  </Button>
                )}
                {have && p.voice !== v.id && (
                  <Button size="small" sx={{ mt: 0.5 }} onClick={() => void voice.update({ piperVoice: v.id })}>
                    Use this voice
                  </Button>
                )}
                {busy && (
                  <LinearProgress
                    sx={{ mt: 0.5, maxWidth: 360 }}
                    variant={pct == null ? 'indeterminate' : 'determinate'}
                    value={pct ?? 0}
                    aria-label={`Downloading ${v.label}`}
                  />
                )}
                {busy && (
                  <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                    {pull!.status}
                    {pct != null ? ` · ${pct}%` : ''}
                  </Typography>
                )}
                {pull?.error && (
                  <Typography variant="caption" color="error" sx={{ display: 'block' }}>
                    {pull.error}
                  </Typography>
                )}
              </Box>
            )
          })}
          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.75 }}>
            {p.engineLicense}
            {s.snap ? ' In the snap, Piper is kept in the snap’s own folder.' : ''}
          </Typography>
        </>
      )}
    </Box>
  )

  return (
    <Box ref={rootRef} id="voice-settings" sx={{ mt: 2 }} data-testid="voice-settings">
      <Divider sx={{ my: 1.5 }} />
      <Typography variant="subtitle2">Voice</Typography>
      <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
        Talk through your notes and answer Study questions out loud. Speech goes to the provider below; with Ollama it stays on
        this computer.
      </Typography>
      <FormControlLabel
        control={<Switch checked={settings.enabled} onChange={(e) => void voice.update({ enabled: e.target.checked })} />}
        label="Voice study"
      />
      {settings.enabled && (
        <Stack spacing={1.25} sx={{ mt: 0.5 }}>
          <FormControlLabel
            control={<Switch checked={settings.spokenReplies} onChange={(e) => void voice.update({ spokenReplies: e.target.checked })} />}
            label="Spoken replies"
          />
          {(status?.providers.length ?? 0) > 1 && (
            <FormControl size="small" sx={{ maxWidth: 360 }}>
              <InputLabel id="voice-provider-label">Listening provider</InputLabel>
              <Select
                labelId="voice-provider-label"
                label="Listening provider"
                value={settings.providerId}
                onChange={(e) => {
                  const id = String(e.target.value)
                  void chooseVoiceProvider(id, isOllama(id), 'listen')
                }}
              >
                {status!.providers.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.label}
                    {p.local ? '' : ' (cloud: your audio leaves this computer)'}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
          {status && !status.ollama && (
            <ModelField
              label="Speech-to-text model"
              value={settings.sttModel}
              options={(status.models ?? []).filter((m) => !SPEECH_OUT.test(m))}
              onCommit={(sttModel) => void voice.update({ sttModel })}
            />
          )}
          {(status?.providers.length ?? 0) > 1 && (
            <FormControl size="small" sx={{ maxWidth: 360 }}>
              <InputLabel id="voice-speech-provider-label" shrink>
                Speaking provider
              </InputLabel>
              <Select
                labelId="voice-speech-provider-label"
                label="Speaking provider"
                notched
                value={settings.speechProviderId ?? ''}
                displayEmpty
                onChange={(e) => {
                  const id = String(e.target.value)
                  void chooseVoiceProvider(id, !!id && isOllama(id), 'speak')
                }}
              >
                <MenuItem value="">Same as listening</MenuItem>
                {status!.providers.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.label}
                    {p.local ? '' : ' (cloud: replies are sent to it)'}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
          {status && !speechOllama && (
            <ModelField
              label="Speech model (spoken replies)"
              value={settings.ttsModel}
              options={speechModels.filter((m) => !SPEECH_IN.test(m))}
              onCommit={(ttsModel) => void voice.update({ ttsModel })}
            />
          )}
          {status && !status.local && (
            <Alert severity="warning">
              {status.providerLabel} is a cloud provider, so your recordings{splitProviders ? '' : ' and Vault’s replies'} are sent to it.
            </Alert>
          )}
          {status && splitProviders && status.speechLocal === false && (
            <Alert severity="warning">{speechLabel} is a cloud provider, so Vault’s replies are sent to it.</Alert>
          )}
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <FormControl size="small" sx={{ minWidth: 260 }}>
              <InputLabel id="voice-voice-label">Voice</InputLabel>
              <Select
                labelId="voice-voice-label"
                label="Voice"
                value={current}
                onChange={(e) => {
                  const v = String(e.target.value)
                  const i = v.indexOf(':')
                  const output = v.slice(0, i) as 'provider' | 'piper' | 'system'
                  if (output === 'piper') void voice.update({ output, piperVoice: v.slice(i + 1) })
                  else void voice.update({ output, voice: v.slice(i + 1) })
                }}
              >
                {options.map((o) => (
                  <MenuItem key={o.key} value={o.key}>
                    {o.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <Button size="small" onClick={() => void test()} disabled={testing}>
              {testing ? 'Speaking…' : 'Test voice'}
            </Button>
          </Stack>
          {notice && <Typography variant="caption">{notice}</Typography>}
          {voice.checking && <Typography variant="caption">Checking speech models…</Typography>}
          {status && (
            <Box role="status">
              <Typography variant="body2">
                Speech to text ({status.sttModel}): {status.canTranscribe ? 'ready' : 'not ready'}
              </Typography>
              {status.sttHint && (
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                  {status.sttHint}
                </Typography>
              )}
              {status.ollama && status.reachable && !status.canTranscribe && pullRow(status.sttModel)}
              {!status.ollama && !status.canTranscribe && status.suggested?.sttModel && (
                <Button size="small" variant="outlined" sx={{ mt: 0.5 }} onClick={() => void voice.update({ sttModel: status.suggested!.sttModel! })}>
                  Use {status.suggested.sttModel}
                </Button>
              )}
              <Typography variant="body2" sx={{ mt: 1 }}>
                Spoken replies ({piperSpeaks ? 'Piper' : status.canSpeak ? status.ttsModel : 'this computer’s voices'}): ready
              </Typography>
              {status.ttsHint && (
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                  {status.ttsHint}
                </Typography>
              )}
              {speechOllama && (status.speechReachable ?? status.reachable) && !status.canSpeak && pullRow(status.ttsModel)}
              {piper && piperSection(piper, status)}
              {status.snap && (
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 1 }}>
                  Installed as a snap: to use the microphone, run sudo snap connect local-knowledge-vault:audio-record once.
                </Typography>
              )}
            </Box>
          )}
          <Button size="small" sx={{ alignSelf: 'flex-start' }} onClick={() => void voice.refresh()} disabled={voice.checking}>
            Re-check speech
          </Button>
        </Stack>
      )}
    </Box>
  )
}
