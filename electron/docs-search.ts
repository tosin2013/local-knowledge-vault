/**
 * Documentation search over connected MCP servers, then "save as note" (#463).
 *
 * Import, then cite: results are shown to the user and become ordinary notes only
 * when the user saves one, so answers keep citing notes (`[itm_…]`) and nothing
 * here changes the grounding contract. Only read-only tools are called, only on
 * servers the user turned doc search on for, and never with a browser sign-in.
 */
import { callMcpTool, docsServerInfo, ensureDocsSession } from './mcp-client'
import { createItem } from './db'
import { heuristicTags } from './import-url'
import type {
  DocsSaveInput,
  DocsSearchInput,
  DocsSearchResponse,
  DocsSearchResult,
  Item,
  McpToolSummary,
} from './types'

const MAX_RESULTS = 10
const MAX_RESULT_CHARS = 8000
const MAX_QUERY_CHARS = 500
const MAX_SAVED_CHARS = 20000

/** Names that suggest a tool changes something. Such tools are never called. */
const WRITE_NAME = /create|update|delete|remove|write|post|send|set_|add|insert|patch|put|upload|move|rename|execute|run|publish|deploy/i
const SEARCH_NAME = /search|query|find|lookup/i
const READ_NAME = /search|query|find|lookup|fetch|read|get|list|resolve/i
const QUERY_ARGS = ['query', 'search_phrase', 'q', 'keyword', 'keywords', 'search', 'text', 'question']

/** A tool doc search may call: marked read-only, or (unmarked) named like a read with no write word. */
export function isReadTool(t: McpToolSummary): boolean {
  if (WRITE_NAME.test(t.name)) return false
  return t.readOnly === true || READ_NAME.test(t.name)
}

/** The tool a generic search uses: a read-only tool named like a search, preferring marked ones. */
export function pickSearchTool(tools: McpToolSummary[]): McpToolSummary | null {
  const candidates = tools.filter((t) => isReadTool(t) && SEARCH_NAME.test(t.name))
  return candidates.find((t) => t.readOnly === true) ?? candidates[0] ?? null
}

/** The argument that carries the query, from the tool's input names. */
export function queryArg(tool: McpToolSummary): string {
  const inputs = tool.inputs ?? []
  return QUERY_ARGS.find((a) => inputs.includes(a)) ?? inputs[0] ?? 'query'
}

/** Text parts of an MCP tool result's `content`, joined. */
export function contentText(content: unknown): string {
  if (!Array.isArray(content)) return typeof content === 'string' ? content : ''
  return content
    .map((c) => (c && typeof c === 'object' && (c as { type?: string }).type === 'text' ? String((c as { text?: unknown }).text ?? '') : ''))
    .filter(Boolean)
    .join('\n\n')
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n…` : text
}

function fromJson(text: string, version?: string, source?: string): DocsSearchResult[] | null {
  const trimmed = text.trim()
  if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) return null
  let data: unknown
  try {
    data = JSON.parse(trimmed)
  } catch {
    return null
  }
  const list = Array.isArray(data)
    ? data
    : data && typeof data === 'object'
      ? ((data as Record<string, unknown>).results ?? (data as Record<string, unknown>).items ?? (data as Record<string, unknown>).documents)
      : null
  if (!Array.isArray(list)) return null
  const out: DocsSearchResult[] = []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const str = (...keys: string[]) => {
      for (const k of keys) if (typeof r[k] === 'string' && (r[k] as string).trim()) return (r[k] as string).trim()
      return ''
    }
    // Red Hat Documentation puts the text in `abstract` and sometimes leaves `title`
    // empty with the full title in `allTitle` (seen 2026-12-14).
    const body = str('content', 'text', 'abstract', 'snippet', 'context', 'description', 'summary', 'excerpt')
    const title = str('title', 'allTitle', 'name', 'heading') || body.split('\n')[0].slice(0, 120)
    const url = str('url', 'link', 'source', 'href')
    if (!body && !title) continue
    out.push({ title: title || 'Untitled', ...(url ? { url } : {}), text: clip(body || title, MAX_RESULT_CHARS), ...(version ? { version } : {}), ...(source ? { source } : {}) })
  }
  return out
}

/**
 * Turn a documentation server's text into results. Understands Context7's blocks
 * ("### Title", "Source: URL", text, separated by a dashed line), JSON lists, and
 * Markdown headings; anything else becomes one result.
 */
export function parseDocResults(text: string, opts: { version?: string; source?: string; fallbackTitle?: string } = {}): DocsSearchResult[] {
  const { version, source } = opts
  const json = fromJson(text, version, source)
  if (json) return json.slice(0, MAX_RESULTS)
  let chunks = text.split(/^\s*-{5,}\s*$/m)
  if (chunks.length < 2) {
    const headed = text.split(/^(?=#{2,4}\s)/m)
    if (headed.filter((c) => /^#{2,4}\s/.test(c)).length >= 2) chunks = headed
  }
  const out: DocsSearchResult[] = []
  for (const chunk of chunks) {
    let body = chunk.trim()
    if (!body) continue
    const heading = body.match(/^#{1,4}\s+(.+)$/m)
    const sourceLine = body.match(/^Source:\s*(\S+)\s*$/m)
    const url = sourceLine?.[1] ?? body.match(/https?:\/\/[^\s)>\]]+/)?.[0]
    if (heading) body = body.replace(heading[0], '')
    if (sourceLine) body = body.replace(sourceLine[0], '')
    body = body.trim()
    const title = (heading?.[1] ?? body.split('\n')[0] ?? opts.fallbackTitle ?? 'Untitled').trim().slice(0, 300)
    if (!body && !title) continue
    out.push({ title: title || opts.fallbackTitle || 'Untitled', ...(url ? { url } : {}), text: clip(body || title, MAX_RESULT_CHARS), ...(version ? { version } : {}), ...(source ? { source } : {}) })
    if (out.length >= MAX_RESULTS) break
  }
  return out
}

/** Library ids in a Context7 `resolve-library-id` answer, best match first. */
export function libraryIds(text: string): string[] {
  return [...text.matchAll(/library ID:\s*(\/\S+)/gi)].map((m) => m[1])
}

/** First library id in a Context7 `resolve-library-id` answer. */
export function firstLibraryId(text: string): string | null {
  return libraryIds(text)[0] ?? null
}

/**
 * Whether a result shows it is for `version`: the version appears in its URL, e.g.
 * "snapshot-final-v1.33" for "v1.33". A server may ignore a version it doesn't
 * have, so a result is only labeled with a version it shows.
 */
export function showsVersion(result: Pick<DocsSearchResult, 'url'>, version: string): boolean {
  const v = version.trim().replace(/^v(?=\d)/i, '')
  if (!v || !result.url) return false
  const esc = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^0-9.])v?${esc}([^0-9]|$)`, 'i').test(result.url)
}

/** Keep the version label only on results that show it. */
function labelVersions(results: DocsSearchResult[], version: string): DocsSearchResult[] {
  return results.map((r) => {
    if (showsVersion(r, version)) return { ...r, version }
    const rest = { ...r }
    delete rest.version
    return rest
  })
}

/** Context7 libraries tried for a versioned search before giving up on the version. */
const MAX_VERSION_LIBRARIES = 3

function isContext7(tools: McpToolSummary[]): boolean {
  const names = new Set(tools.map((t) => t.name))
  return names.has('resolve-library-id') && names.has('query-docs')
}

/** The server answered the call with an error result (e.g. "nothing matched"), as opposed to a connection failure. */
class ToolResultError extends Error {}

async function callText(serverId: string, name: string, args: Record<string, unknown>): Promise<string> {
  const res = await callMcpTool(serverId, name, args)
  const text = contentText(res.content)
  if (res.isError) throw new ToolResultError(text.trim().slice(0, 300) || `${name} failed`)
  return text
}

/** Search one documentation server the user allowed. Read-only tools only. */
export async function searchDocs(input: DocsSearchInput): Promise<DocsSearchResponse> {
  const query = String(input?.query ?? '').trim().slice(0, MAX_QUERY_CHARS)
  const product = String(input?.product ?? '').trim().slice(0, 120)
  const version = String(input?.version ?? '').trim().slice(0, 40)
  if (!query) throw new Error('Type what to look up')
  const info = docsServerInfo(String(input?.serverId ?? ''))
  if (!info) throw new Error('That documentation server is no longer set up')
  if (!info.docsSearch) throw new Error(`Doc search is off for ${info.name}. Turn it on in Plugins → MCP connections.`)

  const tools = await ensureDocsSession(info.id)
  const notes: string[] = []

  if (isContext7(tools)) {
    if (!product) throw new Error('Name the product to search, for example "kubernetes"')
    const resolved = await callText(info.id, 'resolve-library-id', { libraryName: product, query })
    const ids = libraryIds(resolved)
    if (!ids.length) {
      return { serverId: info.id, serverName: info.name, results: [], versioned: false, notes: [`${info.name} has no documentation for "${product}"`] }
    }
    // A library can answer "No documentation … matched" (an MCP error) while the
    // next one has the page (seen for Istio, 2026-12-14), so a miss moves on.
    const misses: string[] = []
    const query1 = async (libraryId: string): Promise<DocsSearchResult[]> => {
      try {
        return parseDocResults(await callText(info.id, 'query-docs', version ? { libraryId, query, version } : { libraryId, query }), {
          source: libraryId,
          fallbackTitle: product,
        })
      } catch (e) {
        if (!(e instanceof ToolResultError)) throw e
        misses.push(e.message)
        return []
      }
    }
    const tried = ids.slice(0, MAX_VERSION_LIBRARIES)
    if (!version) {
      for (const libraryId of tried) {
        const results = await query1(libraryId)
        if (results.length) return { serverId: info.id, serverName: info.name, results, versioned: false, notes }
      }
      return { serverId: info.id, serverName: info.name, results: [], versioned: false, notes: [misses[0] ?? `${info.name} found nothing for that`] }
    }
    // A library without that version may answer with its latest docs, so try the
    // next libraries and keep the first whose results show the version.
    let first: DocsSearchResult[] | null = null
    for (const libraryId of tried) {
      const results = labelVersions(await query1(libraryId), version)
      if (!first && results.length) first = results
      if (results.some((r) => r.version)) {
        return { serverId: info.id, serverName: info.name, results, versioned: true, notes }
      }
    }
    if (!first) {
      return { serverId: info.id, serverName: info.name, results: [], versioned: false, notes: [misses[0] ?? `${info.name} found nothing for that`] }
    }
    notes.push(`${info.name} didn't return docs marked as version ${version}, so these results are marked "version unknown"`)
    return { serverId: info.id, serverName: info.name, results: first, versioned: false, notes }
  }

  const tool = pickSearchTool(tools)
  if (!tool) throw new Error(`${info.name} has no read-only search tool`)
  const takesVersion = (tool.inputs ?? []).includes('version')
  // A search without a version argument still ranks by words, so the version goes
  // into the query: "OpenShift 4.21 back up etcd" returned only 4.21 pages from
  // Red Hat Documentation, where "OpenShift back up etcd" returned none (2026-12-14).
  const words = [product, version && !takesVersion ? version : '', query].filter(Boolean).join(' ')
  const args: Record<string, unknown> = { [queryArg(tool)]: words }
  if (version && takesVersion) args.version = version
  const text = await callText(info.id, tool.name, args)
  let results = parseDocResults(text, { fallbackTitle: query })
  if (version) {
    // Label only results that show the version (a server may ignore it, or have
    // none to pass), and list those first: e.g. Red Hat links carry ".../9/...".
    results = labelVersions(results, version)
    results = [...results.filter((r) => r.version), ...results.filter((r) => !r.version)]
  }
  const shown = results.filter((r) => r.version).length
  if (version && shown < results.length) {
    const how = takesVersion ? `didn't mark every result as version ${version}` : `can't search by version`
    notes.push(
      shown
        ? `${info.name} ${how}. Results for version ${version} are listed first; the rest are marked "version unknown".`
        : `${info.name} ${how}, and none of these results show version ${version}, so they are marked "version unknown".`,
    )
  }
  return { serverId: info.id, serverName: info.name, results, versioned: shown > 0, notes }
}

/** The note body for a saved result: where it came from, then the text. */
export function buildDocNoteBody(serverName: string, result: DocsSearchResult, savedAt: string): string {
  const from = [`${serverName} documentation search`, result.source, result.version ? `version ${result.version}` : 'version unknown']
    .filter(Boolean)
    .join(' · ')
  return [
    ...(result.url ? [`Source URL: ${result.url}`] : []),
    `From: ${from}`,
    `Saved: ${savedAt}`,
    '',
    '---',
    clip(result.text, MAX_SAVED_CHARS),
  ].join('\n')
}

/** Save one search result as an ordinary note, so later answers can cite it. */
export function saveDocResult(input: DocsSaveInput): Item {
  const info = docsServerInfo(String(input?.serverId ?? ''))
  if (!info) throw new Error('That documentation server is no longer set up')
  const r = input?.result
  const text = typeof r?.text === 'string' ? r.text.trim() : ''
  const title = (typeof r?.title === 'string' ? r.title.trim() : '').slice(0, 300) || 'Untitled'
  if (!text) throw new Error('Nothing to save')
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)
  let url = str(r.url, 2000)
  if (url && !/^https?:\/\//i.test(url)) url = undefined
  const result: DocsSearchResult = { title, text, url, version: str(r.version, 40), source: str(r.source, 200) }
  const tags = heuristicTags(url ?? info.url, title, text)
  return createItem({
    title,
    summary: text.replace(/\s+/g, ' ').slice(0, 300),
    body: buildDocNoteBody(info.name, result, new Date().toISOString()),
    para: 'resources',
    kind: tags.kind,
    status: tags.status,
    project: input.project?.trim() || tags.project,
  })
}
