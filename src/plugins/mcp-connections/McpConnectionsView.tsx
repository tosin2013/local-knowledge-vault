import { useCallback, useEffect, useState } from 'react'
import { PluginMcpPresetsSection } from '../contrib'
import {
  Alert,
  Box,
  Button,
  Card,
  CardActions,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  List,
  ListItem,
  ListItemText,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material'
import HubIcon from '@mui/icons-material/Hub'
import AddIcon from '@mui/icons-material/Add'
import type { VaultPluginRenderProps } from '../types'
import type { McpCheckResult, McpPresetId, McpServerSummary, McpToolSummary } from '../../../electron/types'
import { DocsSearchDialog } from '../../features/docs/DocsSearchDialog'

/** Documentation presets (#463), in the order they're offered. */
const DOCS_PRESETS: { id: Exclude<McpPresetId, 'notion'>; name: string; blurb: string }[] = [
  { id: 'context7', name: 'Context7', blurb: 'Open-source docs, incl. Kubernetes and RHEL · no sign-in · can search by version' },
  { id: 'redhat-docs', name: 'Red Hat Documentation', blurb: 'Red Hat product docs · Red Hat sign-in in your browser' },
  { id: 'aws-knowledge', name: 'AWS Knowledge', blurb: 'AWS documentation, blogs and best practices · no sign-in' },
]

/** One line describing a health check (#475): OK or the problem, how long it took, and when. */
export function checkSummary(c: McpCheckResult, now: Date = new Date()): string {
  const took = c.ms < 1000 ? `${c.ms} ms` : `${(c.ms / 1000).toFixed(1)} s`
  const at = new Date(c.checkedAt)
  const when = Number.isNaN(at.getTime())
    ? ''
    : ` · checked ${at.toDateString() === now.toDateString() ? at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : at.toLocaleString()}`
  if (c.ok) {
    const tools = c.toolCount != null ? ` · ${c.toolCount} tool${c.toolCount === 1 ? '' : 's'}` : ''
    return `OK · answered in ${took}${tools}${when}`
  }
  if (c.needsAuth) return `Needs sign-in · click Connect${when}`
  return `Not answering: ${c.error || 'unknown error'} · after ${took}${when}`
}

function statusColor(
  status: McpServerSummary['status']
): 'default' | 'success' | 'warning' | 'error' | 'info' {
  switch (status) {
    case 'connected':
      return 'success'
    case 'authorizing':
      return 'info'
    case 'needs_auth':
      return 'warning'
    case 'error':
      return 'error'
    case 'disconnected':
    default:
      return 'default'
  }
}

/** An IPC error without Electron's "Error invoking remote method 'x': Error:" prefix. */
const ipcMessage = (e: unknown): string =>
  e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : String(e)

/**
 * A tool's description cut to its first sentence or line (at most 140 characters), so cards
 * stay short for servers such as AWS Knowledge whose descriptions run to pages (#475).
 */
export function shortToolDescription(d: string | undefined): string | undefined {
  const firstLine = d?.trim().split('\n')[0].trim()
  if (!firstLine) return undefined
  const sentence = firstLine.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? firstLine
  return sentence.length > 140 ? `${sentence.slice(0, 139).trimEnd()}…` : sentence
}

function statusLabel(status: McpServerSummary['status']): string {
  switch (status) {
    case 'connected':
      return 'Connected'
    case 'authorizing':
      return 'Waiting for authorization…'
    case 'needs_auth':
      return 'Needs sign-in'
    case 'error':
      return 'Failed'
    case 'disconnected':
    default:
      return 'Disconnected'
  }
}

export function McpConnectionsView({ onClose }: VaultPluginRenderProps) {
  const [servers, setServers] = useState<McpServerSummary[]>([])
  const [toolsById, setToolsById] = useState<Record<string, McpToolSummary[]>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newUrl, setNewUrl] = useState('')
  const [addError, setAddError] = useState<string | null>(null)
  const [docsOpen, setDocsOpen] = useState(false)
  const [checks, setChecks] = useState<Record<string, McpCheckResult>>({})
  const [checkingId, setCheckingId] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!window.lkv?.mcp?.listServers) {
      setServers([])
      setError('MCP connections IPC unavailable — restart Vault after updating.')
      return
    }
    try {
      const list = await window.lkv.mcp.listServers()
      setServers(list)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Poll while any server is waiting on the browser OAuth window.
  const anyAuthorizing = servers.some((s) => s.status === 'authorizing') || busyId != null
  useEffect(() => {
    if (!anyAuthorizing) return
    const t = setInterval(() => void refresh(), 1500)
    return () => clearInterval(t)
  }, [anyAuthorizing, refresh])

  const failMessage = (e: unknown): string => {
    const msg = e instanceof Error ? e.message : String(e)
    if (/cancel/i.test(msg)) return 'Sign-in cancelled — click Connect to try again.'
    if (/timed? ?out/i.test(msg)) return 'Sign-in timed out — click Connect to try again.'
    return msg
  }

  const connectNotion = async () => {
    if (!window.lkv?.mcp) return
    setError(null)
    setInfo(null)
    setBusyId('notion')
    try {
      const notion = await window.lkv.mcp.ensureNotion()
      setBusyId(notion.id)
      setInfo('Waiting for authorization… complete sign-in in your browser, or Cancel.')
      await refresh()
      const result = await window.lkv.mcp.connect(notion.id)
      setToolsById((prev) => ({ ...prev, [notion.id]: result.tools }))
      setInfo(
        `Connected${result.server.workspaceId ? ` to workspace ${result.server.workspaceId.slice(0, 8)}…` : ''}. ${result.tools.length} tools available.`
      )
      await refresh()
    } catch (e) {
      setError(failMessage(e))
      setInfo(null)
      await refresh()
    } finally {
      setBusyId(null)
    }
  }

  const connectServer = async (id: string) => {
    if (!window.lkv?.mcp) return
    setError(null)
    setInfo(null)
    setBusyId(id)
    try {
      setInfo('Waiting for authorization… complete sign-in in your browser, or Cancel.')
      const result = await window.lkv.mcp.connect(id)
      setToolsById((prev) => ({ ...prev, [id]: result.tools }))
      setInfo(`Connected. ${result.tools.length} tools available.`)
      await refresh()
    } catch (e) {
      setError(failMessage(e))
      setInfo(null)
      await refresh()
    } finally {
      setBusyId(null)
    }
  }

  const cancelAuth = async (id: string) => {
    if (!window.lkv?.mcp?.cancelAuth) {
      setError('Cancel is unavailable — restart Vault after updating.')
      return
    }
    try {
      await window.lkv.mcp.cancelAuth(id)
      setInfo(null)
      setError('Sign-in cancelled — click Connect to try again.')
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyId(null)
    }
  }

  const disconnectServer = async (id: string) => {
    if (!window.lkv?.mcp) return
    setBusyId(id)
    setError(null)
    try {
      await window.lkv.mcp.disconnect(id)
      setToolsById((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyId(null)
    }
  }

  const removeServer = async (id: string) => {
    if (!window.lkv?.mcp) return
    setBusyId(id)
    setError(null)
    try {
      await window.lkv.mcp.removeServer(id)
      setToolsById((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      setChecks((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyId(null)
    }
  }

  const refreshTools = async (id: string) => {
    if (!window.lkv?.mcp) return
    setBusyId(id)
    setError(null)
    try {
      const tools = await window.lkv.mcp.listTools(id)
      setToolsById((prev) => ({ ...prev, [id]: tools }))
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyId(null)
    }
  }

  /** Health check (#475). Never opens a sign-in; leaves the connection as it was. */
  const checkServer = async (id: string) => {
    if (!window.lkv?.mcp?.check) return
    setCheckingId(id)
    try {
      const result = await window.lkv.mcp.check(id)
      setChecks((prev) => ({ ...prev, [id]: result }))
      // A check can change the status (e.g. to Needs sign-in), so the chip matches the line under it.
      await refresh()
    } catch (e) {
      setChecks((prev) => ({
        ...prev,
        [id]: { ok: false, ms: 0, checkedAt: new Date().toISOString(), error: e instanceof Error ? e.message : String(e) },
      }))
    } finally {
      setCheckingId(null)
    }
  }

  const checkButton = (id: string) => (
    <Button
      size="small"
      disabled={busyId !== null || checkingId !== null}
      onClick={() => void checkServer(id)}
      startIcon={checkingId === id ? <CircularProgress size={14} /> : undefined}
    >
      Check
    </Button>
  )

  const checkLine = (id: string) => {
    // Results are also kept in the main process, so they survive leaving this page.
    const c = checks[id] ?? servers.find((s) => s.id === id)?.lastCheck
    if (!c) return null
    return (
      <Typography
        variant="caption"
        role="status"
        sx={{ display: 'block', mt: 0.5, color: c.ok ? 'success.main' : c.needsAuth ? 'warning.main' : 'error.main' }}
      >
        {checkSummary(c)}
      </Typography>
    )
  }

  const addPreset = async (presetId: Exclude<McpPresetId, 'notion'>) => {
    if (!window.lkv?.mcp?.addPreset) return
    setError(null)
    try {
      await window.lkv.mcp.addPreset(presetId)
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  /** Turning doc search on connects first (Red Hat opens its sign-in), so searches can run later. */
  const toggleDocsSearch = async (s: McpServerSummary, on: boolean) => {
    if (!window.lkv?.mcp?.setDocsSearch) return
    setError(null)
    try {
      if (on && s.status !== 'connected') {
        await connectServer(s.id)
        const now = (await window.lkv.mcp.listServers()).find((x) => x.id === s.id)
        if (now?.status !== 'connected') return
      }
      await window.lkv.mcp.setDocsSearch(s.id, on)
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const submitAdd = async () => {
    if (!window.lkv?.mcp) return
    setAddError(null)
    try {
      await window.lkv.mcp.addServer({ name: newName.trim(), url: newUrl.trim() })
      setAddOpen(false)
      setNewName('')
      setNewUrl('')
      await refresh()
    } catch (e) {
      // Shown inside the dialog, where the address is, not behind it.
      setAddError(ipcMessage(e))
    }
  }

  const notionServer = servers.find((s) => s.preset === 'notion' || s.id === 'notion')
  const otherServers = servers.filter((s) => s !== notionServer)
  /** Built-in documentation servers get their own heading; servers added by URL are "Other". */
  const isDocsPreset = (s: McpServerSummary) => DOCS_PRESETS.some((p) => p.id === s.preset)
  const docServers = otherServers.filter(isDocsPreset)
  const customServers = otherServers.filter((s) => !isDocsPreset(s))

  const renderServerCard = (s: McpServerSummary) => (
    <Card key={s.id} variant="outlined">
      <CardContent>
        <Stack
          direction="row"
          spacing={1}
          sx={{
            alignItems: 'center',
            mb: 0.5,
          }}>
          <Typography variant="subtitle2" sx={{ flex: 1 }}>
            {s.name}
          </Typography>
          <Chip size="small" label={statusLabel(s.status)} color={statusColor(s.status)} />
        </Stack>
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
          }}>
          <code>{s.url}</code>
        </Typography>
        {s.error && s.status !== 'connected' && (
          <Typography variant="caption" color="error" sx={{
            display: 'block',
          }}>
            {s.error}
          </Typography>
        )}
        {renderAuthBusy(s.id, s.status)}
        {checkLine(s.id)}
        <FormControlLabel
          sx={{ mt: 1 }}
          control={
            <Switch
              size="small"
              checked={s.docsSearch === true}
              disabled={busyId !== null}
              onChange={(e) => void toggleDocsSearch(s, e.target.checked)}
            />
          }
          label={<Typography variant="body2">Use for doc search</Typography>}
        />
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
          Ask and Chat can send your search words to this server. Only its read-only tools are used, and
          nothing is saved until you click Save as note.
        </Typography>
      </CardContent>
      <CardActions>
        {s.status === 'authorizing' || busyId === s.id ? (
          <Button size="small" color="warning" onClick={() => void cancelAuth(s.id)}>
            Cancel sign-in
          </Button>
        ) : s.status === 'connected' ? (
          <>
            <Button size="small" disabled={busyId !== null} onClick={() => void disconnectServer(s.id)}>
              Disconnect
            </Button>
            <Button size="small" disabled={busyId !== null} onClick={() => void refreshTools(s.id)}>
              Refresh tools
            </Button>
          </>
        ) : (
          <Button
            size="small"
            variant="contained"
            disabled={busyId !== null}
            onClick={() => void connectServer(s.id)}
          >
            {retryLabel(s.status)}
          </Button>
        )}
        {s.status !== 'authorizing' && busyId !== s.id && checkButton(s.id)}
        <Button size="small" color="error" disabled={busyId !== null} onClick={() => void removeServer(s.id)}>
          Remove
        </Button>
      </CardActions>
      {toolsById[s.id]?.length ? (
        <Box sx={{ px: 2, pb: 2 }}>
          <Divider sx={{ mb: 1 }} />
          <List dense disablePadding>
            {toolsById[s.id].map((t) => (
              <ListItem key={t.name} disableGutters sx={{ py: 0.25 }}>
                <ListItemText
                  primary={t.name}
                  secondary={shortToolDescription(t.description)}
                  title={t.description}
                  slotProps={{
                    primary: { variant: 'body2', sx: { fontFamily: 'monospace' } },
                    secondary: { variant: 'caption' },
                  }} />
              </ListItem>
            ))}
          </List>
        </Box>
      ) : null}
    </Card>
  )

  const renderAuthBusy = (id: string, status?: McpServerSummary['status']) => {
    const waiting = status === 'authorizing' || busyId === id
    if (!waiting) return null
    return (
      <Stack
        direction="row"
        spacing={1}
        sx={{
          alignItems: 'center',
          mt: 1,
        }}>
        <CircularProgress size={16} />
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            flex: 1,
          }}>
          Waiting for authorization…
        </Typography>
        <Button size="small" color="warning" onClick={() => void cancelAuth(id)}>
          Cancel
        </Button>
      </Stack>
    )
  }

  const retryLabel = (status?: McpServerSummary['status']) => {
    if (status === 'connected') return 'Reconnect'
    if (status === 'error' || status === 'needs_auth') return 'Retry Connect'
    return 'Connect'
  }

  return (
    <Box
      data-testid="mcp-connections-page"
      sx={{
        p: 1.5,
        display: 'flex',
        flexDirection: 'column',
        gap: 1.5,
        height: '100%',
        overflow: 'auto',
        // Keep every card at its natural height so the page scrolls instead of the cards
        // shrinking and clipping their buttons (MUI Cards hide overflow) (#477).
        '& > *': { flexShrink: 0 },
      }}
    >
      <Stack direction="row" spacing={1} sx={{
        alignItems: 'center',
      }}>
        <HubIcon color="primary" fontSize="small" />
        <Typography
          variant="subtitle1"
          sx={{
            fontWeight: 600,
            flex: 1,
          }}>
          MCP connections
        </Typography>
        {servers.some((s) => s.docsSearch) && (
          <Button size="small" variant="outlined" onClick={() => setDocsOpen(true)}>
            Search docs
          </Button>
        )}
        <Button
          size="small"
          variant="outlined"
          startIcon={<AddIcon />}
          onClick={() => setAddOpen(true)}
        >
          Add MCP server
        </Button>
        {onClose && (
          <Button size="small" onClick={onClose}>
            Back to Ask
          </Button>
        )}
      </Stack>

      <Typography variant="body2" sx={{
        color: 'text.secondary',
      }}>
        Connect a documentation server so you can search official docs from Ask and Chat and save what you find
        as notes, or connect Notion or another MCP server. Sign-in, when a server needs it, opens in your browser.
      </Typography>

      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {info && (
        <Alert severity="info" onClose={() => setInfo(null)}>
          {info}
        </Alert>
      )}

      {DOCS_PRESETS.some((p) => !servers.some((s) => s.preset === p.id)) && (
        <Card variant="outlined">
          <CardContent>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              Add a documentation server
            </Typography>
            <Stack spacing={1}>
              {DOCS_PRESETS.filter((p) => !servers.some((s) => s.preset === p.id)).map((p) => (
                <Stack key={p.id} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Box sx={{ flex: 1 }}>
                    <Typography variant="body2">{p.name}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {p.blurb}
                    </Typography>
                  </Box>
                  <Button size="small" variant="outlined" onClick={() => void addPreset(p.id)}>
                    Add {p.name}
                  </Button>
                </Stack>
              ))}
            </Stack>
          </CardContent>
        </Card>
      )}

      <PluginMcpPresetsSection
        existingUrls={servers.map((s) => s.url)}
        onAdded={() => void refresh()}
        onError={setError}
      />

      <Card variant="outlined">
        <CardContent>
          <Stack
            direction="row"
            spacing={1}
            sx={{
              alignItems: 'center',
              mb: 1,
            }}>
            <Typography variant="subtitle2" sx={{ flex: 1 }}>
              Notion
            </Typography>
            {notionServer && (
              <Chip
                size="small"
                label={statusLabel(notionServer.status)}
                color={statusColor(notionServer.status)}
              />
            )}
          </Stack>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              mb: 1,
            }}>
            Official Notion MCP · browser sign-in
          </Typography>
          {notionServer?.workspaceId && (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
              }}>
              Workspace: {notionServer.workspaceId}
              {notionServer.emailDomain ? ` · ${notionServer.emailDomain}` : ''}
            </Typography>
          )}
          {notionServer?.error && notionServer.status !== 'connected' && (
            <Typography
              variant="caption"
              color="error"
              sx={{
                display: 'block',
                mt: 0.5,
              }}>
              {notionServer.error}
            </Typography>
          )}
          {notionServer && renderAuthBusy(notionServer.id, notionServer.status)}
          {notionServer && checkLine(notionServer.id)}
        </CardContent>
        <CardActions>
          {notionServer?.status === 'authorizing' || busyId === notionServer?.id || busyId === 'notion' ? (
            <Button
              size="small"
              color="warning"
              onClick={() => void cancelAuth(notionServer?.id || 'notion')}
            >
              Cancel sign-in
            </Button>
          ) : (
            <Button
              variant="contained"
              size="small"
              disabled={busyId !== null}
              onClick={() => void connectNotion()}
              startIcon={
                busyId === 'notion' || busyId === notionServer?.id ? (
                  <CircularProgress size={14} />
                ) : undefined
              }
            >
              {notionServer
                ? `${retryLabel(notionServer.status)}${notionServer.status === 'connected' ? ' Notion' : ''}`
                : 'Connect Notion'}
            </Button>
          )}
          {notionServer?.status === 'connected' && (
            <>
              <Button
                size="small"
                disabled={busyId !== null}
                onClick={() => void disconnectServer(notionServer.id)}
              >
                Disconnect
              </Button>
              <Button
                size="small"
                disabled={busyId !== null}
                onClick={() => void refreshTools(notionServer.id)}
              >
                Refresh tools
              </Button>
            </>
          )}
          {notionServer && notionServer.status !== 'authorizing' && checkButton(notionServer.id)}
        </CardActions>
        {notionServer && (toolsById[notionServer.id]?.length || notionServer.toolCount) ? (
          <Box sx={{ px: 2, pb: 2 }}>
            <Divider sx={{ mb: 1 }} />
            <Typography variant="caption" sx={{
              color: 'text.secondary',
            }}>
              Tools ({toolsById[notionServer.id]?.length ?? notionServer.toolCount ?? 0})
            </Typography>
            <List dense disablePadding>
              {(toolsById[notionServer.id] ?? []).map((t) => (
                <ListItem key={t.name} disableGutters sx={{ py: 0.25 }}>
                  <ListItemText
                    primary={t.name}
                    secondary={shortToolDescription(t.description)}
                    title={t.description}
                    slotProps={{
                      primary: { variant: 'body2', sx: { fontFamily: 'monospace' } },
                      secondary: { variant: 'caption' },
                    }} />
                </ListItem>
              ))}
            </List>
          </Box>
        ) : null}
      </Card>

      {docServers.length > 0 && (
        <Typography variant="subtitle2" sx={{ mt: 1 }}>
          Documentation servers
        </Typography>
      )}
      {docServers.map(renderServerCard)}

      {customServers.length > 0 && (
        <Typography variant="subtitle2" sx={{ mt: 1 }}>
          Other MCP servers
        </Typography>
      )}
      {customServers.map(renderServerCard)}

      <Alert severity="info" variant="outlined">
        <Typography variant="body2">
          This is the in-app Notion connection. A separate local Bridge (for Obsidian or scripts) is
          optional and unrelated — you do not need Cursor’s connector for Notion here.
        </Typography>
      </Alert>

      <DocsSearchDialog open={docsOpen} onClose={() => setDocsOpen(false)} />

      <Dialog
        open={addOpen}
        onClose={() => {
          setAddOpen(false)
          setAddError(null)
        }}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>Add MCP server</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {addError && <Alert severity="error">{addError}</Alert>}
            <TextField
              label="Name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              fullWidth
              size="small"
              placeholder="My MCP server"
            />
            <TextField
              label="URL (Streamable HTTP)"
              value={newUrl}
              onChange={(e) => {
                setNewUrl(e.target.value)
                setAddError(null)
              }}
              error={addError != null}
              fullWidth
              size="small"
              placeholder="https://example.com/mcp"
              helperText="Remote MCP endpoint. OAuth is used when the server advertises it."
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setAddOpen(false)
              setAddError(null)
            }}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            disabled={!newName.trim() || !newUrl.trim()}
            onClick={() => void submitAdd()}
          >
            Add
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
