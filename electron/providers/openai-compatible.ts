/**
 * Generic OpenAI-compatible adapter:
 *   GET  {baseUrl}/models
 *   POST {baseUrl}/chat/completions   (Authorization: Bearer <key> — optional for local servers)
 * Used by LM Studio, OpenAI, OpenRouter, Mistral, DeepSeek, Together, Groq, xAI, Gemini (OpenAI
 * endpoint) and any custom URL (vLLM, llama.cpp server, LocalAI …). Never logs the key.
 */
import {
  errMessage,
  fetchWithTimeout,
  isReasoningModel,
  joinUrl,
  readErrorDetail,
  stripThinking,
  type GenerateInput,
  type GenerateResult,
} from './http'

export interface OpenAiTarget {
  baseUrl: string
  apiKey?: string | null
  /** Label used in error messages ("OpenAI", "LM Studio" …). */
  label?: string
  extraHeaders?: Record<string, string>
}

function headers(t: OpenAiTarget, json: boolean): Record<string, string> {
  const h: Record<string, string> = { ...(t.extraHeaders ?? {}) }
  if (json) h['Content-Type'] = 'application/json'
  if (t.apiKey) h.Authorization = `Bearer ${t.apiKey}`
  return h
}

export async function openAiListModels(
  t: OpenAiTarget,
  timeoutMs = 6000
): Promise<{ ok: true; models: string[] } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout(
      joinUrl(t.baseUrl, '/models'),
      { method: 'GET', headers: headers(t, false) },
      timeoutMs
    )
    if (!res.ok) return { ok: false, error: await readErrorDetail(res, t.label ?? 'Provider') }
    const data = (await res.json()) as { data?: Array<{ id?: string }>; models?: Array<{ id?: string; name?: string }> }
    const rows = data.data ?? data.models ?? []
    const models = rows
      .map((m) => m.id ?? (m as { name?: string }).name)
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
    return { ok: true, models: [...new Set(models)] }
  } catch (err) {
    return { ok: false, error: errMessage(err) }
  }
}

/** Build the request body. Exported for tests. */
export function buildOpenAiChatBody(
  model: string,
  input: GenerateInput,
  opts: { temperature?: number | null } = {}
): Record<string, unknown> {
  const messages: Array<{ role: string; content: string }> = []
  if (input.system) messages.push({ role: 'system', content: input.system })
  messages.push({ role: 'user', content: input.prompt })
  // Streaming (#414) only when the caller listens for pieces of the reply.
  const body: Record<string, unknown> = { model, messages, stream: !!input.onDelta }
  const temp = opts.temperature === undefined ? 0.2 : opts.temperature
  if (temp !== null) body.temperature = temp
  if (input.maxTokens) body.max_tokens = input.maxTokens
  // Structured calls to reasoning models ask for low reasoning effort so the
  // budget is spent on the answer, not the thinking (#275). Only reasoning
  // families get the parameter — others reject unknown fields.
  if (input.reasoningEffort && isReasoningModel(model)) body.reasoning_effort = input.reasoningEffort
  return body
}

async function postChat(t: OpenAiTarget, body: Record<string, unknown>, timeoutMs: number) {
  return fetchWithTimeout(
    joinUrl(t.baseUrl, '/chat/completions'),
    { method: 'POST', headers: headers(t, true), body: JSON.stringify(body) },
    timeoutMs
  )
}

type ChatChoice = {
  message?: { content?: string | Array<{ type?: string; text?: string }> }
  delta?: { content?: string | null }
  finish_reason?: string | null
}

/**
 * Read an OpenAI-style `stream: true` reply (server-sent events: `data: {json}`
 * lines, ending with `data: [DONE]`), passing each content delta to `onDelta`
 * (#414). A server that ignores `stream` and answers with plain JSON still works.
 */
export async function readOpenAiStream(
  res: Response,
  onDelta: (text: string) => void
): Promise<{ text: string; finishReason?: string | null }> {
  if (/application\/json/i.test(res.headers.get('content-type') ?? '')) {
    const data = (await res.json()) as { choices?: ChatChoice[] }
    const choice = data.choices?.[0]
    const text = contentText(choice?.message?.content)
    if (text) onDelta(text)
    return { text, finishReason: choice?.finish_reason }
  }
  let out = ''
  let finishReason: string | null | undefined
  const absorb = (line: string): void => {
    if (!line.startsWith('data:')) return
    const payload = line.slice(5).trim()
    if (!payload || payload === '[DONE]') return
    try {
      const chunk = JSON.parse(payload) as { choices?: ChatChoice[] }
      const choice = chunk.choices?.[0]
      const piece = choice?.delta?.content
      if (piece) {
        out += piece
        onDelta(piece)
      }
      if (choice?.finish_reason) finishReason = choice.finish_reason
    } catch {
      /* ignore a malformed event */
    }
  }
  const body = res.body
  if (body) {
    const reader = body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let nl = buffer.indexOf('\n')
      while (nl >= 0) {
        absorb(buffer.slice(0, nl).trim())
        buffer = buffer.slice(nl + 1)
        nl = buffer.indexOf('\n')
      }
    }
    absorb((buffer + decoder.decode()).trim())
  }
  return { text: out, finishReason }
}

function contentText(content: string | Array<{ type?: string; text?: string }> | undefined): string {
  return Array.isArray(content) ? content.map((c) => c.text ?? '').join('') : (content ?? '')
}

export async function openAiChat(
  t: OpenAiTarget,
  model: string,
  input: GenerateInput
): Promise<GenerateResult> {
  const timeoutMs = input.timeoutMs ?? 180_000
  try {
    let body = buildOpenAiChatBody(model, input)
    let res = await postChat(t, body, timeoutMs)
    if (!res.ok && res.status === 400) {
      // Some models (e.g. reasoning families) reject custom temperature /
      // max_tokens / reasoning_effort — retry plain (#275).
      const detail = await readErrorDetail(res, t.label ?? 'Provider')
      if (/temperature|max_tokens|reasoning_effort|unsupported (parameter|value)/i.test(detail)) {
        body = buildOpenAiChatBody(
          model,
          { ...input, maxTokens: undefined, reasoningEffort: undefined },
          { temperature: null },
        )
        res = await postChat(t, body, timeoutMs)
      } else {
        return { ok: false, error: detail }
      }
    }
    if (!res.ok) return { ok: false, error: await readErrorDetail(res, t.label ?? 'Provider') }
    if (input.onDelta) {
      const streamed = await readOpenAiStream(res, input.onDelta)
      return { ok: true, text: stripThinking(streamed.text), truncated: streamed.finishReason === 'length' }
    }
    const data = (await res.json()) as { choices?: ChatChoice[] }
    const choice = data.choices?.[0]
    const text = contentText(choice?.message?.content)
    // A "length" finish means the output-token limit was hit — reasoning models
    // can spend the whole budget thinking and leave nothing for the answer (#275).
    const truncated = choice?.finish_reason === 'length'
    return { ok: true, text: stripThinking(text), truncated }
  } catch (err) {
    return { ok: false, error: errMessage(err) }
  }
}
