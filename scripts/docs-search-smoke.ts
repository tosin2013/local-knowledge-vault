/**
 * Headless smoke for documentation search over MCP, then save as note (#463).
 * Two local mock MCP servers, no network:
 *  - a Context7-shaped server (resolve-library-id + query-docs, which takes `version`);
 *  - a generic docs server (a search tool without `version`);
 *  - an AWS Knowledge-shaped server (#475) answering with a real, shortened response.
 * Both also expose a write tool that doc search must never call.
 *
 *   npm run test:docs-search
 *
 * Runs under Electron-as-Node so better-sqlite3 matches Electron's ABI.
 */
import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'

let passed = 0
let failed = 0
function assert(cond: boolean, msg: string): void {
  if (cond) {
    passed++
    console.log(`  ✓ ${msg}`)
  } else {
    failed++
    console.error(`  ✗ ${msg}`)
  }
}
async function rejects(fn: () => Promise<unknown>, re: RegExp, msg: string): Promise<void> {
  try {
    await fn()
    assert(false, `${msg} (did not throw)`)
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    assert(re.test(m), `${msg} — "${m}"`)
  }
}

/** Real AWS Knowledge search text, shortened (scripts/fixtures/docs-search). */
const AWS_TEXT: string = (
  JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'docs-search', 'aws-knowledge-search.json'), 'utf8')) as { text: string }
).text

const calls: { server: string; tool: string; args: Record<string, unknown> }[] = []

const C7_DOCS = [
  '### Expose a Deployment as a Service',
  '',
  'Source: https://example.test/docs/v1.33/expose.md',
  '',
  'Use `kubectl expose deployment web --port=80` to create a Service.',
  '',
  '--------------------------------',
  '',
  '### Scale a Deployment',
  '',
  'Source: https://example.test/docs/v1.33/scale.md',
  '',
  'Run `kubectl scale deployment web --replicas=3`.',
].join('\n')

function context7Server(): McpServer {
  const s = new McpServer({ name: 'Mock Context7', version: '1.0.0' })
  s.registerTool(
    'resolve-library-id',
    { description: 'Find a library', inputSchema: { libraryName: z.string(), query: z.string() }, annotations: { readOnlyHint: true } },
    async (args) => {
      calls.push({ server: 'c7', tool: 'resolve-library-id', args })
      const text = args.libraryName === 'nothing'
        ? 'No libraries found.'
        : 'Available Libraries:\n\n- Title: Kubernetes site\n- Context7-compatible library ID: /websites/site\n----------\n- Title: Kubernetes\n- Context7-compatible library ID: /kubernetes/website\n- Description: docs'
      return { content: [{ type: 'text' as const, text }] }
    },
  )
  s.registerTool(
    'query-docs',
    { description: 'Query docs', inputSchema: { libraryId: z.string(), query: z.string(), version: z.string().optional() }, annotations: { readOnlyHint: true } },
    async (args) => {
      calls.push({ server: 'c7', tool: 'query-docs', args })
      // The website library ignores versions and answers with its latest docs.
      const text = args.libraryId === '/websites/site' ? C7_DOCS.replace(/\/v1\.33\//g, '/latest/') : C7_DOCS
      return { content: [{ type: 'text' as const, text }] }
    },
  )
  s.registerTool(
    'delete_library',
    { description: 'A write tool doc search must never call', inputSchema: { id: z.string() } },
    async (args) => {
      calls.push({ server: 'c7', tool: 'delete_library', args })
      return { content: [{ type: 'text' as const, text: 'deleted' }] }
    },
  )
  return s
}

function genericServer(): McpServer {
  const s = new McpServer({ name: 'Mock Docs', version: '1.0.0' })
  s.registerTool(
    'create_page',
    { description: 'A write tool doc search must never call', inputSchema: { title: z.string() } },
    async (args) => {
      calls.push({ server: 'gen', tool: 'create_page', args })
      return { content: [{ type: 'text' as const, text: 'created' }] }
    },
  )
  s.registerTool(
    'docs_search',
    { description: 'Search docs', inputSchema: { search_phrase: z.string(), limit: z.number().optional() } },
    async (args) => {
      calls.push({ server: 'gen', tool: 'docs_search', args })
      if (String(args.search_phrase).includes('logical volume')) {
        // Shaped like Red Hat Documentation's redhat_docs_search (2026-12-14): text in
        // `abstract`, `title` sometimes empty with the title in `allTitle`, versions in the URL.
        const rh = (v: number, title: string) => ({
          title,
          allTitle: `Basic logical volume management - Red Hat Enterprise Linux ${v}`,
          abstract: `Run lvcreate -L 1G -n lv1 vg1 on RHEL ${v}.`,
          url: `https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/${v}/html/lvm/basic`,
        })
        return { content: [{ type: 'text' as const, text: JSON.stringify({ intent: null, results: [rh(8, 'LVM on 8'), rh(9, ''), rh(6, 'LVM on 6')] }) }] }
      }
      const results = [
        { title: 'Configure firewalld zones', url: 'https://docs.example.test/firewalld', content: 'firewall-cmd --permanent --add-service=http' },
      ]
      return { content: [{ type: 'text' as const, text: JSON.stringify({ results }) }] }
    },
  )
  return s
}

/** Shaped like AWS Knowledge (probed 2026-12-17): `aws___`-prefixed, all marked read-only. */
function awsServer(): McpServer {
  const s = new McpServer({ name: 'AWSKnowledgeMCP', version: '1.0.0' })
  s.registerTool(
    'aws___search_documentation',
    {
      description: 'Search AWS documentation',
      inputSchema: { search_phrase: z.string(), limit: z.number().optional(), topics: z.array(z.string()).optional() },
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      calls.push({ server: 'aws', tool: 'aws___search_documentation', args })
      return { content: [{ type: 'text' as const, text: AWS_TEXT }] }
    },
  )
  s.registerTool(
    'aws___read_documentation',
    { description: 'Read a page', inputSchema: { requests: z.array(z.object({ url: z.string() })) }, annotations: { readOnlyHint: true } },
    async () => ({ content: [{ type: 'text' as const, text: 'page' }] }),
  )
  return s
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : undefined)
      } catch (e) {
        reject(e)
      }
    })
    req.on('error', reject)
  })
}

/** A stateless Streamable HTTP MCP server: a fresh server + transport per request. */
function startServer(make: () => McpServer, port = 0): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer(async (req, res) => {
    try {
      if (req.method !== 'POST' || req.url !== '/mcp') {
        res.writeHead(405).end()
        return
      }
      const body = await readJsonBody(req)
      const mcp = make()
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
      res.on('close', () => {
        void transport.close()
        void mcp.close()
      })
      await mcp.connect(transport)
      await transport.handleRequest(req, res, body)
    } catch (e) {
      if (!res.headersSent) res.writeHead(500).end(String(e))
    }
  })
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port
      resolve({
        url: `http://127.0.0.1:${port}/mcp`,
        close: () => new Promise((r) => {
          server.closeAllConnections()
          server.close(() => r())
        }),
      })
    })
  })
}

async function main(): Promise<void> {
  console.log('\n=== Documentation search over MCP (#463) ===\n')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-docs-'))
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { initDb, closeDb } = require('../electron/db')
  initDb(path.join(dir, 'test.sqlite'))
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mcp = require('../electron/mcp-client') as typeof import('../electron/mcp-client')
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const docs = require('../electron/docs-search') as typeof import('../electron/docs-search')
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { searchQuery } = require('../electron/search') as typeof import('../electron/search')
  mcp.setMcpUserDataDir(dir)

  console.log('Parsing')
  const parsed = docs.parseDocResults(C7_DOCS, { version: 'v1.33', source: '/kubernetes/website' })
  assert(parsed.length === 2, 'Context7 blocks split on the dashed line')
  assert(parsed[0].title === 'Expose a Deployment as a Service', 'title comes from the ### heading')
  assert(parsed[0].url === 'https://example.test/docs/v1.33/expose.md', 'url comes from the Source: line')
  assert(!parsed[0].text.includes('Source:') && parsed[0].text.includes('kubectl expose'), 'text keeps the docs and drops the Source line')
  assert(parsed[1].version === 'v1.33' && parsed[1].source === '/kubernetes/website', 'version and source are carried')
  const fromJson = docs.parseDocResults(JSON.stringify([{ title: 'A', url: 'https://x.test/a', snippet: 'alpha' }]))
  assert(fromJson.length === 1 && fromJson[0].text === 'alpha' && fromJson[0].url === 'https://x.test/a', 'JSON result lists are read')
  const aws = docs.parseDocResults(AWS_TEXT)
  assert(aws.length === 3, 'AWS Knowledge results nested under content.result are read one by one')
  assert(aws[1].title === 'EKS managed nodegroups' && aws[1].url === 'https://docs.aws.amazon.com/eks/latest/eksctl/nodegroup-managed.html', 'AWS titles and links are kept')
  assert(aws[1].text.startsWith('## Upgrading managed nodegroups'), 'AWS text comes from context')
  assert(docs.parseDocResults(JSON.stringify({ data: { results: [{ title: 'D', text: 'd' }] } })).length === 1, 'a list one level down under data is read')
  assert(docs.parseDocResults(JSON.stringify({ a: { b: { results: [{ title: 'D', text: 'd' }] } } }), { fallbackTitle: 'q' }).length === 1, 'deeper nesting stays one result')
  const plain = docs.parseDocResults('Just one answer with no structure.', { fallbackTitle: 'q' })
  assert(plain.length === 1 && plain[0].version === undefined, 'unstructured text is one result, version unknown')
  assert(docs.firstLibraryId('- Context7-compatible library ID: /a/b\n- Context7-compatible library ID: /c/d') === '/a/b', 'first library id is picked')
  assert(docs.libraryIds('- Context7-compatible library ID: /a/b\n- Context7-compatible library ID: /c/d').join() === '/a/b,/c/d', 'all library ids are read in order')
  assert(docs.showsVersion({ url: 'https://github.com/k/w/blob/snapshot-final-v1.33/x.md' }, 'v1.33'), 'a version in the URL is recognised')
  assert(docs.showsVersion({ url: 'https://docs.example.test/rhel/10/html/x' }, '10'), 'a bare major version in the path is recognised')
  assert(!docs.showsVersion({ url: 'https://kubernetes.io/docs/x/' }, 'v1.33'), 'a URL without the version does not count')
  assert(!docs.showsVersion({ url: 'https://x.test/v1.330/a' }, 'v1.33') && !docs.showsVersion({ url: 'https://x.test/v11.33/a' }, 'v1.33'), 'a longer version does not count')
  assert(!docs.showsVersion({}, 'v1.33'), 'no URL, no version')
  assert(docs.contentText([{ type: 'text', text: 'a' }, { type: 'image', data: 'x' }, { type: 'text', text: 'b' }]) === 'a\n\nb', 'only text content is read')

  console.log('\nTool selection')
  assert(docs.isReadTool({ name: 'query-docs', readOnly: true }), 'a read-only tool may be called')
  assert(docs.isReadTool({ name: 'search_documentation' }), 'an unmarked search tool may be called')
  assert(!docs.isReadTool({ name: 'create_page' }), 'an unmarked write tool is never called')
  assert(!docs.isReadTool({ name: 'delete_page', readOnly: true }), 'a write-named tool is refused even if marked read-only')
  assert(docs.pickSearchTool([{ name: 'create_page' }, { name: 'docs_search', inputs: ['search_phrase'] }])?.name === 'docs_search', 'the search tool is picked over a write tool')
  assert(docs.queryArg({ name: 'docs_search', inputs: ['limit', 'search_phrase'] }) === 'search_phrase', 'the query argument is found by name')

  const c7 = await startServer(context7Server)
  const gen = await startServer(genericServer)
  const awsMock = await startServer(awsServer)
  try {
    console.log('\nPresets and the doc-search switch')
    const preset = mcp.addPresetServer('context7')
    assert(preset.id === 'context7' && preset.name === 'Context7' && preset.url === 'https://mcp.context7.com/mcp', 'Context7 preset is added')
    assert(preset.docsSearch === false, 'doc search is off by default')
    assert(mcp.addPresetServer('context7').id === 'context7' && mcp.listMcpServers().filter((s) => s.preset === 'context7').length === 1, 'adding the preset twice keeps one')
    const rh = mcp.addPresetServer('redhat-docs')
    assert(rh.url === 'https://docs-mcp.api.redhat.com/mcp' && rh.name === 'Red Hat Documentation', 'Red Hat preset is added')
    const awsPreset = mcp.addPresetServer('aws-knowledge')
    assert(awsPreset.id === 'aws-knowledge' && awsPreset.name === 'AWS Knowledge' && awsPreset.url === 'https://knowledge-mcp.global.api.aws', 'AWS Knowledge preset is added')
    await mcp.removeMcpServer('context7')
    await mcp.removeMcpServer('redhat-docs')
    await mcp.removeMcpServer('aws-knowledge')
    assert(!mcp.listMcpServers().some((s) => s.preset === 'aws-knowledge'), 'removing the AWS preset removes it')

    // Mock servers stand in for the real ones.
    const c7s = mcp.addMcpServer({ name: 'Context7 (mock)', url: c7.url })
    const gens = mcp.addMcpServer({ name: 'Docs (mock)', url: gen.url })

    await rejects(() => docs.searchDocs({ serverId: c7s.id, query: 'expose', product: 'kubernetes' }), /Doc search is off/, 'search is refused while doc search is off')
    assert(mcp.setDocsSearch(c7s.id, true).docsSearch === true, 'doc search can be turned on')
    await rejects(() => docs.searchDocs({ serverId: c7s.id, query: 'expose', product: 'kubernetes' }), /Connect .* first/, 'a server never connected is not connected silently')
    assert(calls.length === 0, 'no tool was called before connecting')

    await mcp.connectMcpServer(c7s.id)
    const tools = await mcp.listMcpTools(c7s.id)
    assert(tools.find((t) => t.name === 'query-docs')?.readOnly === true, 'readOnlyHint is kept on tool summaries')
    assert(tools.find((t) => t.name === 'delete_library')?.readOnly !== true, 'unmarked tools are not read-only')
    assert((tools.find((t) => t.name === 'query-docs')?.inputs ?? []).includes('version'), 'tool argument names are kept')
    await mcp.disconnectMcpServer(c7s.id)

    console.log('\nContext7-shaped search')
    await rejects(() => docs.searchDocs({ serverId: c7s.id, query: 'expose' }), /Name the product/, 'Context7 needs a product')
    const r = await docs.searchDocs({ serverId: c7s.id, query: 'expose a deployment', product: 'kubernetes', version: 'v1.33' })
    assert(r.results.length === 2 && r.versioned === true, 'results come back, versioned')
    const qs = calls.filter((c) => c.tool === 'query-docs')
    assert(qs.length === 2 && qs[0].args.libraryId === '/websites/site' && qs[0].args.version === 'v1.33', 'the first library is asked for the version')
    assert(qs[1].args.libraryId === '/kubernetes/website', 'it ignored the version, so the next library is tried')
    assert(r.results[0].version === 'v1.33' && r.results[0].source === '/kubernetes/website', 'results come from the library that has the version')
    const missing = await docs.searchDocs({ serverId: c7s.id, query: 'expose', product: 'kubernetes', version: 'v9.99' })
    assert(missing.versioned === false && missing.results.length === 2 && missing.results.every((x) => x.version === undefined), 'a version no library shows is not claimed')
    assert(/didn't return docs marked as version v9\.99/.test(missing.notes[0] ?? ''), 'the user is told the version was not found')
    assert(missing.results[0].source === '/websites/site', 'the best match is still shown, as version unknown')
    const none = await docs.searchDocs({ serverId: c7s.id, query: 'x', product: 'nothing' })
    assert(none.results.length === 0 && /no documentation/.test(none.notes[0] ?? ''), 'an unknown product returns no results with a note')
    const unversioned = await docs.searchDocs({ serverId: c7s.id, query: 'scale', product: 'kubernetes' })
    assert(unversioned.versioned === false && unversioned.results[0].version === undefined, 'no version asked → version unknown')

    console.log('\nGeneric search')
    mcp.setDocsSearch(gens.id, true)
    await mcp.connectMcpServer(gens.id)
    const g = await docs.searchDocs({ serverId: gens.id, query: 'open http in the firewall', version: '10' })
    const gcall = calls.find((c) => c.tool === 'docs_search')
    assert(gcall?.args.search_phrase === '10 open http in the firewall' && gcall?.args.version === undefined, 'the query goes in search_phrase with the version in its words; no version argument is sent')
    assert(g.versioned === false && /version unknown/.test(g.notes[0] ?? ''), 'a server without versions says so')
    assert(g.results.length === 1 && g.results[0].title === 'Configure firewalld zones' && g.results[0].version === undefined, 'JSON results are read, version unknown')
    const lvm = await docs.searchDocs({ serverId: gens.id, query: 'create a logical volume', product: 'RHEL', version: '9' })
    assert(calls.some((c) => c.tool === 'docs_search' && c.args.search_phrase === 'RHEL 9 create a logical volume'), 'product and version lead the search words')
    assert(lvm.results.length === 3, 'a result with an empty title is kept')
    assert(lvm.results[0].title === 'Basic logical volume management - Red Hat Enterprise Linux 9', 'an empty title falls back to allTitle')
    assert(lvm.results[0].text === 'Run lvcreate -L 1G -n lv1 vg1 on RHEL 9.', 'the text comes from abstract')
    assert(lvm.results[0].version === '9' && lvm.results.slice(1).every((r) => r.version === undefined), 'results for the version are labeled and listed first')
    assert(lvm.versioned === true && /listed first/.test(lvm.notes[0] ?? ''), 'the user is told the rest are version unknown')
    const lvmNone = await docs.searchDocs({ serverId: gens.id, query: 'create a logical volume', version: '10' })
    assert(lvmNone.versioned === false && lvmNone.results.every((r) => r.version === undefined) && /none of these results show version 10/.test(lvmNone.notes[0] ?? ''), 'no result for the version: all unknown, with a note')
    assert(!calls.some((c) => c.tool === 'delete_library' || c.tool === 'create_page'), 'write tools were never called')

    console.log('\nAWS Knowledge-shaped search (#475)')
    const awss = mcp.addMcpServer({ name: 'AWS Knowledge (mock)', url: awsMock.url })
    mcp.setDocsSearch(awss.id, true)
    await mcp.connectMcpServer(awss.id)
    const a = await docs.searchDocs({ serverId: awss.id, query: 'managed node group upgrade', product: 'EKS' })
    const acall = calls.find((c) => c.tool === 'aws___search_documentation')
    assert(acall?.args.search_phrase === 'EKS managed node group upgrade', 'the AWS search tool is picked and the words go in search_phrase')
    assert(a.results.length === 3 && a.results.every((x) => x.url?.startsWith('https://')), 'AWS search gives three separate results with links')
    const awsNote = docs.saveDocResult({ serverId: awss.id, result: a.results[1] })
    assert(awsNote.title === 'EKS managed nodegroups' && awsNote.body.startsWith('Source URL: https://docs.aws.amazon.com/'), 'an AWS result is saved as a note with its link')
    assert(searchQuery({ text: 'nodegroup' }).hits.some((h) => h.id === awsNote.id), 'the saved AWS note is found by search')

    console.log('\nCheck status follows the server (#475)')
    const flaky = await startServer(genericServer)
    const flakyPort = Number(new URL(flaky.url).port)
    const fl = mcp.addMcpServer({ name: 'Flaky docs', url: flaky.url })
    await mcp.connectMcpServer(fl.id)
    await flaky.close()
    const down = await mcp.checkMcpServer(fl.id)
    assert(down.ok === false && /^Nothing answered at 127\.0\.0\.1/.test(down.error ?? ''), `Check of a connected server that went down says so in plain words — "${down.error}"`)
    await rejects(() => mcp.connectMcpServer(fl.id), /^Nothing answered at 127\.0\.0\.1/, 'a server that is down fails to connect, in plain words')
    assert(mcp.listMcpServers().find((x) => x.id === fl.id)?.status === 'error', 'its chip says Error')
    const back = await startServer(genericServer, flakyPort)
    const ok = await mcp.checkMcpServer(fl.id)
    assert(ok.ok === true && mcp.listMcpServers().find((x) => x.id === fl.id)?.status === 'disconnected', 'once it answers, Check clears the old Error chip')
    await back.close()

    console.log('\nSave as note')
    const item = docs.saveDocResult({ serverId: c7s.id, result: r.results[0], project: 'CKA' })
    assert(item.id.startsWith('itm_') && item.title === 'Expose a Deployment as a Service', 'the result is saved as a note')
    assert(item.project === 'CKA' && item.para === 'resources', 'the chosen project is used')
    assert(item.body.startsWith('Source URL: https://example.test/docs/v1.33/expose.md'), 'the note records the source URL')
    assert(/From: Context7 \(mock\) documentation search · \/kubernetes\/website · version v1\.33/.test(item.body), 'the note records server, library and version')
    const hits = searchQuery({ text: 'kubectl expose' }).hits
    assert(hits.some((h) => h.id === item.id), 'the saved note is found by search, so answers can cite it')
    const g0 = docs.saveDocResult({ serverId: gens.id, result: g.results[0] })
    assert(/version unknown/.test(g0.body), 'a result without a version is saved as version unknown')
    const bad = docs.saveDocResult({ serverId: gens.id, result: { title: 'x', text: 'y', url: 'javascript:alert(1)' } })
    assert(!bad.body.includes('javascript:'), 'a non-http source URL is dropped')
    await rejects(async () => docs.saveDocResult({ serverId: gens.id, result: { title: 'x', text: '  ' } }), /Nothing to save/, 'an empty result is refused')

    console.log('\nSwitching off')
    mcp.setDocsSearch(gens.id, false)
    await rejects(() => docs.searchDocs({ serverId: gens.id, query: 'firewall' }), /Doc search is off/, 'turning it off stops searches')
  } finally {
    await c7.close()
    await gen.close()
    await awsMock.close()
    closeDb()
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
