import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { McpConnectionsView, checkSummary, shortToolDescription } from '../../src/plugins/mcp-connections/McpConnectionsView'
import { lkvMock, makeMcpServer, makeMcpTool } from './lkv'

describe('McpConnectionsView: layout (#477)', () => {
  it('keeps every card at its natural height so the page scrolls instead of clipping them', async () => {
    const lkv = lkvMock()
    lkv.mcp.listServers.mockResolvedValue([
      makeMcpServer('context7', { name: 'Context7', preset: 'context7' }),
      makeMcpServer('mcp_1', { name: 'Other', url: 'https://x/mcp' }),
    ])
    render(<McpConnectionsView />)
    await screen.findByText('Other')
    const page = screen.getByTestId('mcp-connections-page')
    expect(getComputedStyle(page).overflow).toBe('auto')
    const children = Array.from(page.children)
    expect(children.filter((c) => c.classList.contains('MuiCard-root')).length).toBeGreaterThanOrEqual(3)
    for (const child of children) expect(getComputedStyle(child).flexShrink).toBe('0')
  })
})

describe('McpConnectionsView', () => {
  it('renders the Notion card and connect CTA', async () => {
    render(<McpConnectionsView />)
    expect(screen.getByText('MCP connections')).toBeInTheDocument()
    expect(screen.getByText('Connect Notion')).toBeInTheDocument()
  })

  it('connects Notion', async () => {
    const lkv = lkvMock()
    lkv.mcp.ensureNotion.mockResolvedValue(makeMcpServer('notion', { preset: 'notion', name: 'Notion' }))
    lkv.mcp.connect.mockResolvedValue({
      server: makeMcpServer('notion', { preset: 'notion', status: 'connected', workspaceId: 'ws_123' }),
      tools: [makeMcpTool('search')],
    })
    render(<McpConnectionsView />)

    fireEvent.click(await screen.findByText('Connect Notion'))
    await waitFor(() => expect(lkv.mcp.connect).toHaveBeenCalledWith('notion'))
    await waitFor(() => expect(screen.getByText(/Connected/)).toBeInTheDocument())
  })

  it('shows a failure message when connect rejects', async () => {
    const lkv = lkvMock()
    lkv.mcp.connect.mockRejectedValue(new Error('timed out'))
    render(<McpConnectionsView />)
    fireEvent.click(await screen.findByText('Connect Notion'))
    await waitFor(() => expect(screen.getByText(/Sign-in timed out/)).toBeInTheDocument())
  })

  it('lists another server with Connect / Remove', async () => {
    const lkv = lkvMock()
    lkv.mcp.listServers.mockResolvedValue([makeMcpServer('mcp_1', { name: 'Other', url: 'https://x/mcp' })])
    render(<McpConnectionsView />)
    await screen.findByText('Other')
    expect(screen.getByText('Connect')).toBeInTheDocument()
    expect(screen.getByText('Remove')).toBeInTheDocument()
  })

  it('removes a server', async () => {
    const lkv = lkvMock()
    lkv.mcp.listServers.mockResolvedValue([makeMcpServer('mcp_1', { name: 'Other' })])
    render(<McpConnectionsView />)
    await screen.findByText('Other')
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(lkv.mcp.removeServer).toHaveBeenCalledWith('mcp_1'))
  })

  it('adds a server via the dialog', async () => {
    const lkv = lkvMock()
    render(<McpConnectionsView />)
    fireEvent.click(await screen.findByText('Add MCP server'))

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'My server' } })
    fireEvent.change(screen.getByLabelText('URL (Streamable HTTP)'), { target: { value: 'https://example.com/mcp' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    await waitFor(() =>
      expect(lkv.mcp.addServer).toHaveBeenCalledWith({ name: 'My server', url: 'https://example.com/mcp' }),
    )
  })

  it('disconnects a connected server and refreshes its tools', async () => {
    const lkv = lkvMock()
    lkv.mcp.listServers.mockResolvedValue([makeMcpServer('mcp_1', { name: 'Other', status: 'connected' })])
    lkv.mcp.listTools.mockResolvedValue([makeMcpTool('search')])
    render(<McpConnectionsView />)
    await screen.findByText('Other')

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(lkv.mcp.disconnect).toHaveBeenCalledWith('mcp_1'))

    fireEvent.click(screen.getByRole('button', { name: 'Refresh tools' }))
    await waitFor(() => expect(lkv.mcp.listTools).toHaveBeenCalledWith('mcp_1'))
  })
})

describe('McpConnectionsView: Check (#475)', () => {
  it('checks a server and shows OK, time taken and tool count', async () => {
    const lkv = lkvMock()
    lkv.mcp.listServers.mockResolvedValue([makeMcpServer('mcp_1', { name: 'Other', url: 'https://x/mcp' })])
    render(<McpConnectionsView />)
    await screen.findByText('Other')
    const checkButtons = screen.getAllByRole('button', { name: 'Check' })
    fireEvent.click(checkButtons[checkButtons.length - 1])
    await waitFor(() => expect(lkv.mcp.check).toHaveBeenCalledWith('mcp_1'))
    expect(await screen.findByText(/OK · answered in 120 ms · 2 tools/)).toBeInTheDocument()
    expect(lkv.mcp.connect).not.toHaveBeenCalled()
  })

  it('shows the error when a server does not answer', async () => {
    const lkv = lkvMock()
    lkv.mcp.listServers.mockResolvedValue([makeMcpServer('mcp_1', { name: 'Other', url: 'https://x/mcp' })])
    lkv.mcp.check.mockResolvedValue({ ok: false, ms: 2300, checkedAt: '2026-12-17T12:00:00.000Z', error: 'fetch failed' })
    render(<McpConnectionsView />)
    await screen.findByText('Other')
    const checkButtons = screen.getAllByRole('button', { name: 'Check' })
    fireEvent.click(checkButtons[checkButtons.length - 1])
    expect(await screen.findByText(/Not answering: fetch failed · after 2\.3 s/)).toBeInTheDocument()
  })

  it('summarizes results in plain words', () => {
    const now = new Date('2026-12-17T15:00:00')
    const at = new Date('2026-12-17T14:05:00').toISOString()
    expect(checkSummary({ ok: true, ms: 1, checkedAt: at, toolCount: 1 }, now)).toMatch(/^OK · answered in 1 ms · 1 tool · checked /)
    expect(checkSummary({ ok: false, ms: 50, checkedAt: at, needsAuth: true }, now)).toMatch(/^Needs sign-in · click Connect/)
    expect(checkSummary({ ok: false, ms: 50, checkedAt: 'bad' }, now)).toBe('Not answering: unknown error · after 50 ms')
  })
})

describe('McpConnectionsView: headings and status after Check (#475)', () => {
  it('lists built-in documentation servers under their own heading, apart from servers added by URL', async () => {
    lkvMock().mcp.listServers.mockResolvedValue([
      makeMcpServer('aws-knowledge', { name: 'AWS Knowledge', preset: 'aws-knowledge' }),
      makeMcpServer('mcp_1', { name: 'My server', url: 'https://x/mcp' }),
    ])
    render(<McpConnectionsView />)
    await screen.findByText('My server')
    const headings = screen.getAllByText(/^(Documentation servers|Other MCP servers|Add a documentation server)$/).map((h) => h.textContent)
    expect(headings).toEqual(['Add a documentation server', 'Documentation servers', 'Other MCP servers'])
    const docs = screen.getByText('Documentation servers')
    const other = screen.getByText('Other MCP servers')
    const aws = screen.getByText('AWS Knowledge', { selector: 'h6, .MuiTypography-subtitle2' })
    expect(docs.compareDocumentPosition(aws) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(other.compareDocumentPosition(aws) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
  })

  it('has no Other MCP servers heading when only built-in servers are added', async () => {
    lkvMock().mcp.listServers.mockResolvedValue([makeMcpServer('context7', { name: 'Context7', preset: 'context7' })])
    render(<McpConnectionsView />)
    await screen.findByText('Documentation servers')
    expect(screen.queryByText('Other MCP servers')).toBeNull()
  })

  it('refreshes the cards after a check so the chip matches the check line', async () => {
    const lkv = lkvMock()
    const signedOut = makeMcpServer('redhat-docs', { name: 'Red Hat Documentation', preset: 'redhat-docs', status: 'disconnected' })
    lkv.mcp.listServers.mockResolvedValueOnce([signedOut]).mockResolvedValue([{ ...signedOut, status: 'needs_auth' }])
    lkv.mcp.check.mockResolvedValue({ ok: false, ms: 900, checkedAt: '2026-12-17T12:00:00.000Z', needsAuth: true, error: 'needs sign-in' })
    render(<McpConnectionsView />)
    await screen.findByText('Red Hat Documentation', { selector: 'h6, .MuiTypography-subtitle2' })
    expect(screen.getAllByText('Disconnected').length).toBeGreaterThan(0)
    const checkButtons = screen.getAllByRole('button', { name: 'Check' })
    fireEvent.click(checkButtons[checkButtons.length - 1])
    expect(await screen.findByText(/^Needs sign-in · click Connect/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByText('Needs sign-in').length).toBeGreaterThan(0))
  })
})


describe('McpConnectionsView: second review (#475)', () => {
  it('shows an add error inside the dialog, in plain words, without the IPC prefix', async () => {
    const lkv = lkvMock()
    lkv.mcp.addServer.mockRejectedValue(
      new Error("Error invoking remote method 'mcp:addServer': Error: That isn't a full web address."),
    )
    render(<McpConnectionsView />)
    fireEvent.click(await screen.findByText('Add MCP server'))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'X' } })
    fireEvent.change(screen.getByLabelText('URL (Streamable HTTP)'), { target: { value: 'not a url' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText("That isn't a full web address.")).toBeInTheDocument()
    expect(screen.queryByText(/Error invoking remote method/)).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('URL (Streamable HTTP)'), { target: { value: 'https://x/mcp' } })
    expect(within(dialog).queryByText("That isn't a full web address.")).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('shows the last check kept by Vault when the page opens again', async () => {
    lkvMock().mcp.listServers.mockResolvedValue([
      makeMcpServer('mcp_1', {
        name: 'Other',
        url: 'https://x/mcp',
        lastCheck: { ok: true, ms: 230, checkedAt: new Date().toISOString(), toolCount: 5 },
      }),
    ])
    render(<McpConnectionsView />)
    expect(await screen.findByText(/^OK · answered in 230 ms · 5 tools/)).toBeInTheDocument()
  })

  it('lists tools with a short description and keeps the full text on hover', async () => {
    const lkv = lkvMock()
    lkv.mcp.listServers.mockResolvedValue([makeMcpServer('mcp_1', { name: 'AWS', status: 'connected' })])
    const long = 'AWS docs search. Each result is verbatim page text.\n\nPick ONE topic and more rules.'
    lkv.mcp.listTools.mockResolvedValue([makeMcpTool('aws___search_documentation', { description: long })])
    render(<McpConnectionsView />)
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh tools' }))
    const short = await screen.findByText('AWS docs search.')
    expect(short.closest('[title]')?.getAttribute('title')).toBe(long)
    expect(screen.queryByText(/Pick ONE topic/)).not.toBeInTheDocument()
  })

  it('cuts descriptions to the first sentence or 140 characters', () => {
    expect(shortToolDescription(undefined)).toBeUndefined()
    expect(shortToolDescription('  ')).toBeUndefined()
    expect(shortToolDescription('Retrieve a list of all AWS regions.')).toBe('Retrieve a list of all AWS regions.')
    expect(shortToolDescription('Uses v1.2 of the API. More.')).toBe('Uses v1.2 of the API.')
    expect(shortToolDescription('No full stop here\nsecond line')).toBe('No full stop here')
    const cut = shortToolDescription('x'.repeat(200))
    expect(cut?.length).toBe(140)
    expect(cut?.endsWith('…')).toBe(true)
  })
})
