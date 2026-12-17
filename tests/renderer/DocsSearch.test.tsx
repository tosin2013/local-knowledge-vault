import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { DocsSearchDialog } from '../../src/features/docs/DocsSearchDialog'
import { ChatView, type ChatViewProps } from '../../src/features/ChatView'
import { McpConnectionsView } from '../../src/plugins/mcp-connections/McpConnectionsView'
import { lkvMock, makeLlmStatus, makeMcpServer, makeMessage } from './lkv'

const context7 = () => makeMcpServer('context7', { name: 'Context7', preset: 'context7', docsSearch: true, status: 'connected' })

const twoResults = {
  serverId: 'context7',
  serverName: 'Context7',
  versioned: true,
  notes: [],
  results: [
    { title: 'Expose a Deployment', url: 'https://example.test/expose', text: 'kubectl expose deployment web --port=80', version: 'v1.33', source: '/kubernetes/website' },
    { title: 'Scale a Deployment', text: 'kubectl scale deployment web --replicas=3' },
  ],
}

describe('DocsSearchDialog (#463)', () => {
  it('explains how to turn doc search on when no server allows it', async () => {
    lkvMock().mcp.listServers.mockResolvedValue([makeMcpServer('context7', { preset: 'context7', docsSearch: false })])
    render(<DocsSearchDialog open onClose={vi.fn()} />)
    expect(await screen.findByText(/No documentation server is turned on/)).toBeInTheDocument()
    expect(screen.getByText(/add Context7, Red Hat Documentation or AWS Knowledge/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull()
  })

  it('searches with product and version, then saves one result into the project', async () => {
    const lkv = lkvMock()
    lkv.mcp.listServers.mockResolvedValue([context7()])
    lkv.docs.search.mockResolvedValue(twoResults)
    const onAskAgain = vi.fn()
    render(<DocsSearchDialog open onClose={vi.fn()} initialQuery="expose a deployment" project="CKA" onAskAgain={onAskAgain} />)

    expect(await screen.findByText(/Your search words are sent to Context7/)).toBeInTheDocument()
    const searchBtn = screen.getByRole('button', { name: 'Search' })
    expect(searchBtn).toBeDisabled() // Context7 needs a product
    fireEvent.change(screen.getByLabelText(/Product/), { target: { value: 'kubernetes' } })
    fireEvent.change(screen.getByLabelText(/Version/), { target: { value: 'v1.33' } })
    fireEvent.click(searchBtn)

    await waitFor(() =>
      expect(lkv.docs.search).toHaveBeenCalledWith({ serverId: 'context7', query: 'expose a deployment', product: 'kubernetes', version: 'v1.33' }),
    )
    expect(await screen.findByText('Expose a Deployment')).toBeInTheDocument()
    expect(screen.getByText('version v1.33')).toBeInTheDocument()
    expect(screen.getByText('version unknown')).toBeInTheDocument()
    expect(lkv.docs.save).not.toHaveBeenCalled()

    fireEvent.click(screen.getAllByRole('button', { name: 'Save as note' })[0])
    await waitFor(() =>
      expect(lkv.docs.save).toHaveBeenCalledWith({ serverId: 'context7', result: twoResults.results[0], project: 'CKA' }),
    )
    expect(await screen.findByText('Saved as a note')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ask again' }))
    expect(onAskAgain).toHaveBeenCalled()
  })

  it('shows the server note when it can’t search by version', async () => {
    const lkv = lkvMock()
    lkv.mcp.listServers.mockResolvedValue([makeMcpServer('rh', { name: 'Red Hat Documentation', preset: 'redhat-docs', docsSearch: true })])
    lkv.docs.search.mockResolvedValue({ serverId: 'rh', serverName: 'Red Hat Documentation', versioned: false, results: [], notes: ['Red Hat Documentation can’t search by version'] })
    render(<DocsSearchDialog open onClose={vi.fn()} initialQuery="firewalld" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Search' }))
    expect(await screen.findByText(/can’t search by version/)).toBeInTheDocument()
  })

  it('shows a search error', async () => {
    const lkv = lkvMock()
    lkv.mcp.listServers.mockResolvedValue([context7()])
    lkv.docs.search.mockRejectedValue(new Error('Connect Context7 in Plugins → MCP connections first'))
    render(<DocsSearchDialog open onClose={vi.fn()} initialQuery="q" />)
    fireEvent.change(await screen.findByLabelText(/Product/), { target: { value: 'kubernetes' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByText(/Connect Context7/)).toBeInTheDocument()
  })
})

function chatProps(overrides: Partial<ChatViewProps> = {}): ChatViewProps {
  const noop = vi.fn()
  return {
    advanced: false, busy: false, sending: false, llmStatus: makeLlmStatus(), llmChecking: false,
    showFirstRun: false, showSmallHint: false, askEmpty: { title: 't', body: 'b' }, quickAsks: [],
    messages: [], chatOffline: false, threadEndRef: { current: null } as React.RefObject<HTMLDivElement | null>,
    selectedProfileId: 'grounded-helper', userProfiles: [], selectedUserProfile: undefined, prompts: [],
    selectedPromptId: '', projectOptions: [], notesFrom: 'CKA', profileRenameOpen: false, profileRenameName: '',
    profileSaveOpen: false, profileSaveName: '', profileBusy: false, askCustomizeOpen: false, filterSummary: 'All notes',
    stayingInGorgias: false, scopeCoupleHint: null, chatInput: '', chatPlaceholder: 'Ask', sessions: [], activeSessionId: null,
    onRecheck: noop, onAddProvider: noop, onEditProvider: noop, onError: noop, onDismissSmallHint: noop, onChatInput: vi.fn(),
    onSelectNote: noop, onProfileChange: noop, onOpenRename: noop, onRenameName: noop, onRename: noop, onRenameCancel: noop,
    onDeleteProfile: noop, onAskCustomize: noop, onChatPrompt: noop, onNotesFrom: noop, onOpenProfileSave: noop,
    onProfileSaveName: noop, onSaveAsProfile: noop, onProfileSaveCancel: noop, onSend: noop, onSpokenTurn: vi.fn(),
    onOpenVoiceSettings: noop, onNewChat: noop, onExportCitationPack: noop, onSaveAsNote: noop, onSelectSession: noop,
    onDeleteSession: noop,
    ...overrides,
  }
}

const notFoundThread = [
  makeMessage({ id: 'u1', role: 'user', content: 'How do I expose a deployment?', citations_json: null }),
  makeMessage({ id: 'a1', role: 'assistant', content: "I couldn't find that in your notes.", citations_json: null }),
  makeMessage({ id: 'u2', role: 'user', content: 'What is a pod?', citations_json: null }),
  makeMessage({ id: 'a2', role: 'assistant', content: 'A pod is… [itm_1]' }),
]

describe('ChatView: Search the docs (#463)', () => {
  it('is not offered when no server has doc search on', async () => {
    lkvMock().mcp.listServers.mockResolvedValue([makeMcpServer('context7', { preset: 'context7', docsSearch: false })])
    render(<ChatView {...chatProps({ messages: notFoundThread })} />)
    await waitFor(() => expect(lkvMock().mcp.listServers).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Search the docs' })).toBeNull()
  })

  it('is offered only under replies that cite nothing, and searches the question asked', async () => {
    const lkv = lkvMock()
    lkv.mcp.listServers.mockResolvedValue([context7()])
    const props = chatProps({ messages: notFoundThread })
    render(<ChatView {...props} />)
    const buttons = await screen.findAllByRole('button', { name: 'Search the docs' })
    expect(buttons).toHaveLength(1)
    fireEvent.click(buttons[0])
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText(/What to look up/)).toHaveValue('How do I expose a deployment?')
    lkv.docs.search.mockResolvedValue(twoResults)
    fireEvent.change(within(dialog).getByLabelText(/Product/), { target: { value: 'kubernetes' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Search' }))
    fireEvent.click((await within(dialog).findAllByRole('button', { name: 'Save as note' }))[0])
    await waitFor(() => expect(lkv.docs.save).toHaveBeenCalledWith(expect.objectContaining({ project: 'CKA' })))
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Ask again' }))
    expect(props.onChatInput).toHaveBeenCalledWith('How do I expose a deployment?')
  })
})

describe('McpConnectionsView: documentation servers (#463)', () => {
  it('offers the Context7 and Red Hat presets until added', async () => {
    const lkv = lkvMock()
    render(<McpConnectionsView />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add Context7' }))
    await waitFor(() => expect(lkv.mcp.addPreset).toHaveBeenCalledWith('context7'))
    expect(screen.getByRole('button', { name: 'Add Red Hat Documentation' })).toBeInTheDocument()
  })

  it('offers AWS Knowledge as a preset (#475)', async () => {
    const lkv = lkvMock()
    render(<McpConnectionsView />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add AWS Knowledge' }))
    await waitFor(() => expect(lkv.mcp.addPreset).toHaveBeenCalledWith('aws-knowledge'))
  })

  it('hides a preset that is already added', async () => {
    lkvMock().mcp.listServers.mockResolvedValue([makeMcpServer('context7', { name: 'Context7', preset: 'context7' })])
    render(<McpConnectionsView />)
    await screen.findByText('Context7')
    expect(screen.queryByRole('button', { name: 'Add Context7' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Add Red Hat Documentation' })).toBeInTheDocument()
  })

  it('connects before turning doc search on', async () => {
    const lkv = lkvMock()
    const off = makeMcpServer('context7', { name: 'Context7', preset: 'context7', status: 'disconnected' })
    const connected = { ...off, status: 'connected' as const }
    lkv.mcp.listServers.mockResolvedValueOnce([off]).mockResolvedValue([connected])
    lkv.mcp.connect.mockResolvedValue({ server: connected, tools: [] })
    render(<McpConnectionsView />)
    fireEvent.click(await screen.findByRole('switch', { name: 'Use for doc search' }))
    await waitFor(() => expect(lkv.mcp.connect).toHaveBeenCalledWith('context7'))
    await waitFor(() => expect(lkv.mcp.setDocsSearch).toHaveBeenCalledWith('context7', true))
  })

  it('does not turn doc search on when connecting fails', async () => {
    const lkv = lkvMock()
    lkv.mcp.listServers.mockResolvedValue([makeMcpServer('rh', { name: 'Red Hat Documentation', preset: 'redhat-docs', status: 'needs_auth' })])
    lkv.mcp.connect.mockRejectedValue(new Error('Sign-in cancelled'))
    render(<McpConnectionsView />)
    fireEvent.click(await screen.findByRole('switch', { name: 'Use for doc search' }))
    await waitFor(() => expect(lkv.mcp.connect).toHaveBeenCalled())
    expect(lkv.mcp.setDocsSearch).not.toHaveBeenCalled()
  })

  it('turns doc search off without connecting, and offers Search docs when one is on', async () => {
    const lkv = lkvMock()
    lkv.mcp.listServers.mockResolvedValue([context7()])
    render(<McpConnectionsView />)
    expect(await screen.findByRole('button', { name: 'Search docs' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: 'Use for doc search' }))
    await waitFor(() => expect(lkv.mcp.setDocsSearch).toHaveBeenCalledWith('context7', false))
    expect(lkv.mcp.connect).not.toHaveBeenCalled()
  })
})
