import { useEffect, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import type { DocsSearchResponse, McpServerSummary } from '../../../electron/types'

export interface DocsSearchDialogProps {
  open: boolean
  onClose: () => void
  /** Prefills the search box, e.g. the question the notes couldn't answer. */
  initialQuery?: string
  /** Project for saved notes; empty lets Vault pick one from the page. */
  project?: string
  /** Shown after a save: put the question back in the composer so the next answer can cite the new note. */
  onAskAgain?: () => void
  /** Prefills Product, e.g. the exam's product from a lab (#464). */
  initialProduct?: string
  /** The exam's version (#464): prefills Version, which the user can change to search a newer one. */
  examVersion?: string
}

/** Servers the user allowed for doc search (#463). */
export async function listDocsServers(): Promise<McpServerSummary[]> {
  if (!window.lkv?.mcp?.listServers) return []
  try {
    return (await window.lkv.mcp.listServers()).filter((s) => s.docsSearch === true)
  } catch {
    return []
  }
}

/**
 * Search a documentation MCP server and save results as notes (#463). Nothing is
 * saved without a click, and the user is told their search words go to the server.
 */
export function DocsSearchDialog({ open, onClose, initialQuery, project, onAskAgain, initialProduct, examVersion }: DocsSearchDialogProps) {
  const [servers, setServers] = useState<McpServerSummary[]>([])
  const [serverId, setServerId] = useState('')
  const [query, setQuery] = useState('')
  const [product, setProduct] = useState('')
  const [version, setVersion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [response, setResponse] = useState<DocsSearchResponse | null>(null)
  const [saved, setSaved] = useState<Record<number, string>>({})
  const [saving, setSaving] = useState<number | null>(null)

  useEffect(() => {
    if (!open) return
    setQuery(initialQuery ?? '')
    if (initialProduct) setProduct(initialProduct)
    if (examVersion) setVersion(examVersion)
    setResponse(null)
    setSaved({})
    setError(null)
    void listDocsServers().then((list) => {
      setServers(list)
      setServerId((cur) => (list.some((s) => s.id === cur) ? cur : list[0]?.id ?? ''))
    })
  }, [open, initialQuery, initialProduct, examVersion])

  const server = servers.find((s) => s.id === serverId)
  const needsProduct = server?.preset === 'context7'

  const search = async () => {
    if (!serverId || !query.trim()) return
    setBusy(true)
    setError(null)
    setResponse(null)
    setSaved({})
    try {
      setResponse(
        await window.lkv.docs.search({
          serverId,
          query: query.trim(),
          product: product.trim() || undefined,
          version: version.trim() || undefined,
        }),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const save = async (index: number) => {
    if (!response) return
    setSaving(index)
    setError(null)
    try {
      const item = await window.lkv.docs.save({
        serverId: response.serverId,
        result: response.results[index],
        project: project?.trim() || null,
      })
      setSaved((prev) => ({ ...prev, [index]: item.title }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(null)
    }
  }

  const savedCount = Object.keys(saved).length

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md" aria-labelledby="docs-search-title">
      <DialogTitle id="docs-search-title">Search the docs</DialogTitle>
      <DialogContent>
        {servers.length === 0 ? (
          <Alert severity="info" sx={{ mt: 1 }}>
            No documentation server is turned on for search. Open Plugins → MCP connections, add Context7, Red
            Hat Documentation or AWS Knowledge, and turn on <strong>Use for doc search</strong>.
          </Alert>
        ) : (
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <FormControl size="small" sx={{ minWidth: 200 }}>
                <InputLabel id="docs-server-label">Server</InputLabel>
                <Select
                  labelId="docs-server-label"
                  label="Server"
                  value={serverId}
                  onChange={(e) => setServerId(String(e.target.value))}
                >
                  {servers.map((s) => (
                    <MenuItem key={s.id} value={s.id}>
                      {s.name}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <TextField
                size="small"
                label="Product"
                value={product}
                onChange={(e) => setProduct(e.target.value)}
                placeholder="kubernetes"
                required={needsProduct}
                helperText={needsProduct ? 'Context7 searches one product at a time' : 'Optional'}
              />
              <TextField
                size="small"
                label="Version"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="v1.33"
                helperText={
                  examVersion
                    ? version.trim() === examVersion
                      ? `Your exam's version. Change it to search a newer one.`
                      : `Your exam is ${examVersion}.`
                    : "Optional. Use your exam's version."
                }
              />
            </Stack>
            <TextField
              size="small"
              label="What to look up"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void search()
              }}
              fullWidth
            />
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              Your search words are sent to {server?.name ?? 'this server'}. Nothing is saved until you click Save as
              note.
            </Typography>
          </Stack>
        )}

        {error && (
          <Alert severity="error" sx={{ mt: 2 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {busy && (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 2 }}>
            <CircularProgress size={16} />
            <Typography variant="body2">Searching…</Typography>
          </Stack>
        )}
        {response && (
          <Stack spacing={1.5} sx={{ mt: 2 }}>
            {response.notes.map((n) => (
              <Alert key={n} severity="info" variant="outlined">
                {n}
              </Alert>
            ))}
            {response.results.length === 0 && !response.notes.length && (
              <Typography variant="body2">No results.</Typography>
            )}
            {response.results.map((r, i) => (
              <Paper key={`${r.title}-${i}`} variant="outlined" sx={{ p: 1.5 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
                  <Typography variant="subtitle2" sx={{ flex: 1 }}>
                    {r.title}
                  </Typography>
                  <Chip size="small" label={r.version ? `version ${r.version}` : 'version unknown'} />
                </Stack>
                {r.url && (
                  <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', wordBreak: 'break-all' }}>
                    {r.url}
                  </Typography>
                )}
                <Box
                  component="pre"
                  sx={{ whiteSpace: 'pre-wrap', fontSize: 13, maxHeight: 180, overflow: 'auto', m: 0, mt: 1 }}
                >
                  {r.text}
                </Box>
                <Box sx={{ mt: 1 }}>
                  {saved[i] ? (
                    <Chip size="small" color="success" label="Saved as a note" />
                  ) : (
                    <Button size="small" variant="outlined" disabled={saving !== null} onClick={() => void save(i)}>
                      {saving === i ? 'Saving…' : 'Save as note'}
                    </Button>
                  )}
                </Box>
              </Paper>
            ))}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        {savedCount > 0 && onAskAgain && (
          <Button
            onClick={() => {
              onAskAgain()
              onClose()
            }}
          >
            Ask again
          </Button>
        )}
        <Button onClick={onClose}>Close</Button>
        {servers.length > 0 && (
          <Button variant="contained" disabled={busy || !serverId || !query.trim() || (needsProduct && !product.trim())} onClick={() => void search()}>
            Search
          </Button>
        )}
      </DialogActions>
    </Dialog>
  )
}
