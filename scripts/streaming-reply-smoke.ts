/**
 * Offline smoke for streaming replies (#414): the Ollama and OpenAI-compatible
 * adapters pass each piece of a reply on as it arrives, Auto drops a half-streamed
 * reply when it falls through to another provider, providers that don't stream
 * hand over the whole reply once, and a chat turn streams while still returning
 * the finished, citation-checked answer. Local mock server only.
 *
 *   npm run test:streaming
 */
import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'
import type { AddressInfo } from 'net'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-stream-'))
process.env.LKV_USER_DATA_DIR = tmp
process.env.LKV_OLLAMA_URL = 'http://127.0.0.1:9'
process.env.LKV_LMSTUDIO_URL = 'http://127.0.0.1:9/v1'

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

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const sse = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`
const delta = (content: string, finish: string | null = null) => sse({ choices: [{ delta: { content }, finish_reason: finish }] })

let citeId = 'itm_none'
let retryCalls = 0

async function main(): Promise<void> {
  console.log('\n=== Local Knowledge Vault — Streaming replies (#414) ===\n')
  const { PRESET_ENV_KEYS } = require('../electron/providers/presets')
  for (const names of Object.values(PRESET_ENV_KEYS) as string[][]) for (const n of names) delete process.env[n]

  const server = http.createServer((req, res) => {
    const body: Buffer[] = []
    req.on('data', (c: Buffer) => body.push(c))
    req.on('end', async () => {
      const p = new URL(req.url || '/', 'http://x').pathname
      const sent = body.length ? (JSON.parse(Buffer.concat(body).toString()) as { stream?: boolean; temperature?: number }) : {}
      if (p === '/ollama/api/generate') {
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
        res.write(JSON.stringify({ response: 'First sentence. ' }) + '\n')
        await wait(250)
        res.write(JSON.stringify({ thinking: 'hmm' }) + '\n')
        res.end(JSON.stringify({ response: 'Second.', done: true, done_reason: 'stop' }) + '\n')
        return
      }
      if (p === '/sse/chat/completions') {
        if (!sent.stream) {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ choices: [{ message: { content: `Cells make ATP [${citeId}].` } }] }))
          return
        }
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        res.write(`: keep-alive\n\n${delta('Cells make ATP ')}`)
        await wait(250)
        res.write(`data: not-json\n\n${sse({ choices: [{ delta: {} }] })}`)
        res.end(`${delta(`[${citeId}] [itm_fake].`, 'stop')}data: [DONE]`)
        return
      }
      if (p === '/sse-long/chat/completions') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        res.end(`${delta('Cut', 'length')}data: [DONE]\n\n`)
        return
      }
      if (p === '/json/chat/completions') {
        // A server that ignores `stream: true` and answers with plain JSON.
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ choices: [{ message: { content: 'Plain reply.' }, finish_reason: 'stop' }] }))
        return
      }
      if (p === '/json-empty/chat/completions') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ choices: [] }))
        return
      }
      if (p === '/retry/chat/completions') {
        retryCalls++
        if (sent.temperature !== undefined) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: { message: 'temperature unsupported parameter' } }))
          return
        }
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        res.end(delta(sent.stream ? 'Streamed after retry.' : 'not streamed', 'stop'))
        return
      }
      if (p === '/breaker/chat/completions') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        res.write(delta('Half a reply. '))
        await wait(50)
        res.destroy()
        return
      }
      if (p === '/anthropic/messages') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ content: [{ type: 'text', text: 'Whole reply at once.' }] }))
        return
      }
      res.writeHead(404)
      res.end('nope')
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  try {
    const { ollamaGenerate } = require('../electron/ollama') as typeof import('../electron/ollama')
    const { openAiChat, readOpenAiStream, buildOpenAiChatBody } = require('../electron/providers/openai-compatible') as typeof import('../electron/providers/openai-compatible')

    console.log('Ollama adapter')
    {
      const pieces: string[] = []
      let firstAt = 0
      const g = ollamaGenerate('m', { prompt: 'q', onDelta: (t) => { if (!pieces.length) firstAt = Date.now(); pieces.push(t) } }, `${base}/ollama`)
      const r = await g
      const doneAt = Date.now()
      assert(r.ok && r.text === 'First sentence. Second.', 'returns the whole reply')
      assert(pieces.join('|') === 'First sentence. |Second.', 'passes each response piece on, skipping thinking')
      assert(doneAt - firstAt >= 200, 'the first sentence arrives before the reply finishes')
      const plain = await ollamaGenerate('m', { prompt: 'q' }, `${base}/ollama`)
      assert(plain.ok && plain.text === 'First sentence. Second.', 'still works without a listener')
    }

    console.log('\nOpenAI-compatible adapter')
    {
      assert(buildOpenAiChatBody('m', { prompt: 'q' }).stream === false && buildOpenAiChatBody('m', { prompt: 'q', onDelta: () => undefined }).stream === true, 'asks for a stream only when someone listens')
      citeId = 'itm_x'
      const pieces: string[] = []
      let firstAt = 0
      const r = await openAiChat({ baseUrl: `${base}/sse`, label: 'T' }, 'm', { prompt: 'q', onDelta: (t) => { if (!pieces.length) firstAt = Date.now(); pieces.push(t) } })
      const doneAt = Date.now()
      assert(r.ok && r.text === 'Cells make ATP [itm_x] [itm_fake].' && !r.truncated, 'joins server-sent deltas into the reply')
      assert(pieces.length === 2 && pieces[0] === 'Cells make ATP ', 'passes each delta on, ignoring comments, empty and malformed events')
      assert(doneAt - firstAt >= 200, 'the first piece arrives before the reply finishes')
      const long = await openAiChat({ baseUrl: `${base}/sse-long`, label: 'T' }, 'm', { prompt: 'q', onDelta: () => undefined })
      assert(long.ok && long.truncated === true, 'a "length" finish is reported as cut off')
      const seen: string[] = []
      const js = await openAiChat({ baseUrl: `${base}/json`, label: 'T' }, 'm', { prompt: 'q', onDelta: (t) => seen.push(t) })
      assert(js.ok && js.text === 'Plain reply.' && seen.join('') === 'Plain reply.', 'a server that ignores stream still answers (one piece)')
      const empty: string[] = []
      const je = await openAiChat({ baseUrl: `${base}/json-empty`, label: 'T' }, 'm', { prompt: 'q', onDelta: (t) => empty.push(t) })
      assert(je.ok && je.text === '' && empty.length === 0, 'an empty JSON reply streams nothing')
      retryCalls = 0
      const rt = await openAiChat({ baseUrl: `${base}/retry`, label: 'T' }, 'm', { prompt: 'q', onDelta: () => undefined })
      assert(rt.ok && rt.text === 'Streamed after retry.' && retryCalls === 2, 'the plain retry (#275) keeps streaming')
      const noBody = await readOpenAiStream(new Response(null, { headers: { 'content-type': 'text/event-stream' } }), () => undefined)
      assert(noBody.text === '', 'a stream without a body is empty')
      const untyped = await readOpenAiStream(new Response(null), () => undefined)
      assert(untyped.text === '', 'a reply without a content type is read as a stream')
      const jsonOf = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } })
      const parts = await readOpenAiStream(jsonOf({ choices: [{ message: { content: [{ type: 'image' }, { type: 'text', text: 'a' }] } }] }), () => undefined)
      const none = await readOpenAiStream(jsonOf({ choices: [{ message: {} }] }), () => undefined)
      assert(parts.text === 'a' && none.text === '', 'JSON content parts and missing content are handled')
      const tail = await readOpenAiStream(new Response(delta('tail').trim()), () => undefined)
      assert(tail.text === 'tail', 'reads a last event without a trailing newline')
    }

    console.log('\nRouter (llmGenerate)')
    const ps = require('../electron/provider-store') as typeof import('../electron/provider-store')
    const llm = require('../electron/llm') as typeof import('../electron/llm')
    ps.resetProviderStoreCache()
    {
      const breaker = ps.upsertProvider({ kind: 'openai-compatible', label: 'Breaker', baseUrl: `${base}/breaker`, model: 'm', apiKey: 'k', local: false })
      const good = ps.upsertProvider({ kind: 'openai-compatible', label: 'Good', baseUrl: `${base}/sse`, model: 'm', apiKey: 'k', local: false })
      ps.setSelection('auto')
      const events: string[] = []
      const r = await llm.llmGenerate({ prompt: 'q', onDelta: (t) => events.push(`d:${t}`), onReset: () => events.push('reset') })
      assert(r.ok && r.provider === good.id, 'Auto falls through to the next provider')
      assert(events[0] === 'd:Half a reply. ' && events[1] === 'reset' && events[2] === 'd:Cells make ATP ', 'a half-streamed reply is reset before the next provider streams')
      const quiet = await llm.llmGenerate({ prompt: 'q' })
      assert(quiet.ok, 'works without listeners')
      ps.removeProvider(breaker.id)
      ps.removeProvider(good.id)

      const ant = ps.upsertProvider({ kind: 'anthropic', label: 'Claude', baseUrl: `${base}/anthropic`, model: 'm', apiKey: 'k', local: false })
      ps.setSelection(ant.id)
      const once: string[] = []
      const a = await llm.llmGenerate({ prompt: 'q', onDelta: (t) => once.push(t) })
      assert(a.ok && once.length === 1 && once[0] === 'Whole reply at once.', 'a provider that does not stream hands the whole reply over once')
      ps.setSelection('auto')
      ps.removeProvider(ant.id)
    }

    console.log('\nChat turn')
    {
      const db = require('../electron/db') as typeof import('../electron/db')
      const chat = require('../electron/chat') as typeof import('../electron/chat')
      db.initDb(path.join(tmp, 'test.sqlite'))
      const note = db.createItem({ title: 'Cells', body: 'Mitochondria make ATP for the cell through respiration.', kind: 'note', para: 'resources', project: 'Bio' })
      citeId = note.id
      const good = ps.upsertProvider({ kind: 'openai-compatible', label: 'Good', baseUrl: `${base}/sse`, model: 'm', apiKey: 'k', local: false })
      ps.setSelection(good.id)
      const events: import('../electron/types').ChatStreamEvent[] = []
      let closed = false
      const target = { isDestroyed: () => closed, send: (_c: 'chat:stream', ev: import('../electron/types').ChatStreamEvent) => events.push(ev) }
      assert(chat.chatStreamHooks(undefined, target) === undefined && chat.chatStreamHooks('', target) === undefined, 'no stream id → no streaming')
      const hooks = chat.chatStreamHooks('s1', target)!
      const session = db.createSession({ title: 'Talk' })
      const res = await chat.sendChatTurn({ sessionId: session.id, text: 'What do mitochondria make?', filters: { project: 'Bio' }, spoken: true, streamId: 's1' }, hooks)
      hooks.onReset!()
      assert(events.length >= 2 && events[0].type === 'delta' && events.every((e) => e.streamId === 's1'), 'streams tagged pieces of the reply')
      assert(events.some((e) => e.type === 'delta' && e.text.includes('[itm_fake]')), 'the preview is raw (citations not yet checked)')
      assert(events[events.length - 1].type === 'reset', 'reset events are tagged too')
      closed = true
      const before = events.length
      hooks.onDelta('late')
      assert(events.length === before, 'a closed window gets nothing')
      assert(!res.assistant.content.includes('itm_fake') && res.assistant.content.includes(note.id), 'the finished answer drops citations that were not retrieved')
      assert(JSON.parse(res.assistant.citations_json ?? '[]').length === 1, 'the finished answer carries the checked citations')
      const plain = await chat.sendChatTurn({ sessionId: session.id, text: 'And mitochondria again?', filters: { project: 'Bio' } })
      assert(plain.assistant.content.includes(note.id), 'a turn without a stream still answers')
      ps.setSelection('auto')
      ps.removeProvider(good.id)
      db.closeDb()
    }
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    fs.rmSync(tmp, { recursive: true, force: true })
  }

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`)
  if (failed > 0) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
