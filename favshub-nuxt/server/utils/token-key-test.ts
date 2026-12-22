/**
 * Server-side "请求一次" probe for a public token-key card.
 *
 * The built-in prompt is fixed (no user prompt): a minimal chat / Responses
 * request must contain "pong"; an image-only key must return a real image
 * payload from /images/generations.
 *
 * Outbound requests go through the same pinned-DNS + hard-deadline approach
 * as token-deals/fetch-models: a key owner could otherwise point base_url at
 * 127.0.0.1 / metadata and turn this public button into an SSRF proxy.
 */
import http from 'node:http'
import https from 'node:https'
import dns from 'node:dns/promises'
import { randomUUID } from 'node:crypto'
import { isPrivateHostname, isPrivateIP } from './favicon-download'

export interface TokenKeyProbeResult {
  ok: boolean
  protocol: string
  model: string
  message: string
  duration_ms: number
}

const MAX_BODY_BYTES = 2_000_000
const REQUEST_DEADLINE_MS = 40_000
const DNS_TIMEOUT_MS = 5_000
const MAX_BASES = 4
const CHAT_PROMPT = 'Reply with exactly one word: pong'
const EXPECTED = 'pong'
const IMAGE_PROMPT = 'A tiny solid red circle centered on a white background. Minimal, simple.'
const IMAGE_MODEL_RE = /(gpt-image|image-|-image|dall-e|dall_|flux|seedream|stable-diffusion|imagen|midjourney|nano-banana|seedance|kling|veo)/i
const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36'
const FALLBACK_CHAT_MODELS = ['gpt-4o-mini', 'gpt-3.5-turbo', 'deepseek-chat']

class OutboundError extends Error {
  code: string
  constructor(message: string, code = 'network_error') {
    super(message)
    this.name = 'OutboundError'
    this.code = code
  }
}

interface HttpResult {
  status: number
  contentType: string
  text: string
}

interface ResolvedTarget {
  url: URL
  addrs: Array<{ address: string; family: number }>
}

interface Attempt {
  ok: boolean
  protocol: string
  model: string
  message: string
  stopAll: boolean
  fallbackResponses?: boolean
}

async function resolveSafeTarget(urlStr: string): Promise<ResolvedTarget> {
  let u: URL
  try {
    u = new URL(urlStr)
  } catch {
    throw new OutboundError('API 地址格式不正确')
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new OutboundError('API 地址仅支持 http/https')
  if (u.username || u.password) throw new OutboundError('API 地址不能内嵌账号密码')
  if (isPrivateHostname(u.hostname)) throw new OutboundError('不允许访问内网地址')

  let addrs: Array<{ address: string; family: number }> = []
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    addrs = await Promise.race([
      dns.lookup(u.hostname, { all: true }) as Promise<Array<{ address: string; family: number }>>,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('dns timeout')), DNS_TIMEOUT_MS)
      }),
    ])
  } catch {
    throw new OutboundError('域名解析失败，请检查 API 地址')
  } finally {
    if (timer) clearTimeout(timer)
  }
  if (!addrs.length) throw new OutboundError('域名解析失败，请检查 API 地址')
  for (const a of addrs) {
    if (isPrivateIP(a.address)) throw new OutboundError('不允许访问内网地址')
  }
  return { url: u, addrs }
}

function requestOnce(
  url: URL,
  addr: { address: string; family: number },
  method: 'GET' | 'POST',
  headers: Record<string, string>,
  body: Buffer | null,
  timeoutMs: number,
): Promise<HttpResult> {
  const mod = url.protocol === 'https:' ? https : http
  const port = url.port || (url.protocol === 'https:' ? 443 : 80)

  return new Promise((resolve, reject) => {
    const req = mod.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port,
      path: url.pathname + url.search,
      method,
      headers,
      lookup: (_hostname: string, options: any, cb: any) => {
        if (options && options.all) cb(null, [{ address: addr.address, family: addr.family }])
        else cb(null, addr.address, addr.family)
      },
      timeout: timeoutMs,
    } as any, (res) => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_BODY_BYTES) {
          req.destroy(new OutboundError('目标站点响应体过大'))
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => resolve({
        status: res.statusCode || 0,
        contentType: String(res.headers['content-type'] || ''),
        text: Buffer.concat(chunks).toString('utf8'),
      }))
      res.on('error', reject)
    })

    const hardTimer = setTimeout(
      () => req.destroy(new OutboundError('目标站点响应超时，请稍后重试')),
      timeoutMs,
    )
    req.on('close', () => clearTimeout(hardTimer))
    req.on('timeout', () => req.destroy(new OutboundError('目标站点响应超时，请稍后重试')))
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

async function safeRequest(
  urlStr: string,
  method: 'GET' | 'POST',
  headers: Record<string, string>,
  body: Buffer | null,
  deadline: number,
): Promise<HttpResult> {
  const remaining = deadline - Date.now()
  if (remaining <= 0) throw new OutboundError('目标站点响应超时，请稍后重试')
  const target = await resolveSafeTarget(urlStr)
  let lastErr: unknown
  for (const addr of target.addrs) {
    try {
      return await requestOnce(target.url, addr, method, headers, body, Math.max(1, deadline - Date.now()))
    } catch (err) {
      lastErr = err
    }
  }
  if (lastErr instanceof OutboundError) throw lastErr
  throw new OutboundError('站点服务器无法连接该 API 地址（可能超时或被网络屏蔽，不代表 Key 一定失效）')
}

function candidateBases(input: string): string[] {
  let u: URL
  try {
    u = new URL(String(input || '').trim())
  } catch {
    return []
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return []
  const out: string[] = []
  const add = (x: string) => {
    if (x && !out.includes(x) && out.length < MAX_BASES) out.push(x)
  }
  const path = u.pathname.replace(/\/+$/, '')
  if (/^\/url$/i.test(path)) {
    add(u.origin + '/' + u.search)
    add(u.origin + '/v1' + u.search)
    return out
  }
  add(u.origin + path + u.search)
  if (!path) add(u.origin + '/v1' + u.search)
  else if (!/\/v\d+(?:beta\d*)?$/i.test(path)) add(u.origin + path + '/v1' + u.search)
  return out
}

function isImageModel(model: string): boolean {
  return IMAGE_MODEL_RE.test(model)
}

function parseJson(text: string): any {
  try { return JSON.parse(text) } catch { return null }
}

function cleanModelList(models: unknown): string[] {
  if (!Array.isArray(models)) return []
  const out: string[] = []
  for (const m of models) {
    const id = typeof m === 'string' ? m.trim() : ''
    if (id && id.length <= 160 && !out.includes(id)) out.push(id)
  }
  return out.slice(0, 50)
}

function looksHtml(contentType: string, text: string): boolean {
  return /html/i.test(contentType) || /^\s*<!doctype html/i.test(text) || /^\s*<html/i.test(text)
}

function classifyFailure(status: number, contentType: string, text: string): string {
  if (status === 401) return '鉴权失败：Key 无效或已失效（401）'
  if (status === 403) return '请求被上游拒绝：额度不足、Key 受限或不可用（403）'
  if (status === 404 || status === 405) return `接口不存在或模型不可用（${status}）`
  if (status === 429) return '请求过于频繁或额度受限（429）'
  if (status >= 500) return `上游服务异常（${status}）`
  if (looksHtml(contentType, text)) return '上游返回了网页而不是 API 响应，API 地址可能不正确'
  if (status === 0) return '无法连接该 API 地址'
  return `请求未通过（HTTP ${status}）`
}

function chatText(choice: any): string {
  if (!choice || typeof choice !== 'object') return ''
  const message = choice.message
  if (!message || typeof message !== 'object') return ''
  const pieces: string[] = []
  for (const key of ['content', 'reasoning_content', 'reasoning']) {
    const value = message[key]
    if (typeof value === 'string') pieces.push(value)
    else if (Array.isArray(value)) {
      for (const part of value) {
        if (typeof part === 'string') pieces.push(part)
        else if (part && typeof part === 'object') {
          const text = part.text || part.content
          if (typeof text === 'string') pieces.push(text)
        }
      }
    }
  }
  return pieces.join('\n')
}

function responseOutputText(response: any): string {
  if (!response || typeof response !== 'object') return ''
  const pieces: string[] = []
  if (typeof response.output_text === 'string') pieces.push(response.output_text)
  if (Array.isArray(response.output)) {
    for (const item of response.output) {
      if (!item || typeof item !== 'object' || !Array.isArray(item.content)) continue
      for (const part of item.content) {
        if (part && typeof part === 'object' && typeof part.text === 'string') pieces.push(part.text)
      }
    }
  }
  return pieces.join('\n')
}

function parseResponsesSse(text: string): { completed: boolean; failed: boolean; output: string; error: string } {
  let completed = false
  let failed = false
  let output = ''
  let error = ''
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).trim()
    if (!data || data === '[DONE]') continue
    const ev = parseJson(data)
    if (!ev || typeof ev !== 'object') continue
    const type = String(ev.type || ev.event || '')
    if (type === 'response.completed') completed = true
    if (type === 'response.failed' || type === 'error') {
      failed = true
      error = String(ev.error?.message || ev.message || ev.response?.error?.message || '响应流报错')
    }
    if (typeof ev.delta === 'string') output += ev.delta
    if (typeof ev.text === 'string') output += ev.text
    if (typeof ev.output_text === 'string') output += ev.output_text
    if (ev.response) output += responseOutputText(ev.response)
  }
  return { completed, failed, output, error }
}

function headersFor(base: string, key: string, accept = 'application/json'): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Accept: accept,
    'User-Agent': DEFAULT_UA,
  }
  try {
    const host = new URL(base).hostname.toLowerCase()
    if (host === 'opencode.ai' || host.endsWith('.opencode.ai')) {
      headers['x-opencode-session'] = 'ses_' + randomUUID().replace(/-/g, '')
    }
  } catch { /* invalid URL is reported by safeRequest */ }
  return headers
}

function bodyJson(value: unknown): Buffer {
  return Buffer.from(JSON.stringify(value), 'utf8')
}

async function postJson(base: string, key: string, path: string, body: unknown, deadline: number, accept = 'application/json'): Promise<HttpResult> {
  return safeRequest(
    base + path,
    'POST',
    headersFor(base, key, accept),
    bodyJson(body),
    deadline,
  )
}

async function attemptChat(base: string, key: string, models: string[], deadline: number): Promise<Attempt> {
  let message = '请求未通过'
  for (const model of models.slice(0, 2)) {
    let res: HttpResult
    try {
      res = await postJson(base, key, '/chat/completions', {
        model,
        messages: [{ role: 'user', content: CHAT_PROMPT }],
        max_tokens: 16,
        stream: false,
      }, deadline)
    } catch (err) {
      return { ok: false, protocol: 'chat_completions', model, message: (err as Error).message || '无法连接该 API 地址', stopAll: false }
    }
    if (res.status === 404 || res.status === 405) {
      return { ok: false, protocol: 'chat_completions', model, message: `接口未提供 chat/completions（${res.status}）`, stopAll: false, fallbackResponses: true }
    }
    if (res.status < 200 || res.status >= 300) {
      return {
        ok: false, protocol: 'chat_completions', model,
        message: classifyFailure(res.status, res.contentType, res.text),
        stopAll: res.status === 401 || res.status === 403 || res.status === 429,
      }
    }
    if (looksHtml(res.contentType, res.text)) {
      return { ok: false, protocol: 'chat_completions', model, message: '上游返回了网页而不是 API 响应，API 地址可能不正确', stopAll: false }
    }
    const payload = parseJson(res.text)
    if (!payload || typeof payload !== 'object') {
      return { ok: false, protocol: 'chat_completions', model, message: '上游返回的不是 JSON，接口地址可能不正确', stopAll: false }
    }
    if (payload.error) {
      return { ok: false, protocol: 'chat_completions', model, message: '请求失败：上游返回了错误', stopAll: false }
    }
    const choices = Array.isArray(payload.choices) ? payload.choices : []
    const content = choices.map(chatText).join('\n')
    if (content.toLowerCase().includes(EXPECTED)) {
      return { ok: true, protocol: 'chat_completions', model, message: `请求成功：模型 ${model} 返回了 pong（chat/completions）`, stopAll: true }
    }
    message = '上游返回的内容不是预期结果（不是真正的回复）'
  }
  return { ok: false, protocol: 'chat_completions', model: models[0] || '', message, stopAll: false }
}

async function attemptResponses(base: string, key: string, models: string[], deadline: number): Promise<Attempt> {
  let message = '请求未通过'
  for (const model of models.slice(0, 2)) {
    let res: HttpResult
    try {
      res = await postJson(base, key, '/responses', {
        model,
        input: CHAT_PROMPT,
        stream: true,
        max_output_tokens: 32,
      }, deadline, 'text/event-stream')
    } catch (err) {
      return { ok: false, protocol: 'responses', model, message: (err as Error).message || '无法连接该 API 地址', stopAll: false }
    }
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, protocol: 'responses', model, message: classifyFailure(res.status, res.contentType, res.text), stopAll: res.status === 401 || res.status === 403 || res.status === 429 }
    }
    if (looksHtml(res.contentType, res.text)) {
      return { ok: false, protocol: 'responses', model, message: '上游返回了网页而不是 API 响应，API 地址可能不正确', stopAll: false }
    }
    let completed = false
    let output = ''
    if (/data:|event:/.test(res.text)) {
      const sse = parseResponsesSse(res.text)
      if (sse.failed) return { ok: false, protocol: 'responses', model, message: '请求失败：上游响应流报错', stopAll: false }
      completed = sse.completed
      output = sse.output
    } else {
      const payload = parseJson(res.text)
      if (!payload || typeof payload !== 'object') {
        return { ok: false, protocol: 'responses', model, message: '上游返回的不是 JSON，接口地址可能不正确', stopAll: false }
      }
      completed = payload.status === 'completed' || payload.status === 'succeeded'
      output = responseOutputText(payload)
    }
    if (!completed) {
      message = '响应流未完成（没有 response.completed）'
      continue
    }
    if (output.toLowerCase().includes(EXPECTED)) {
      return { ok: true, protocol: 'responses', model, message: `请求成功：模型 ${model} 返回了 pong（Responses）`, stopAll: true }
    }
    message = '上游返回的内容不是预期结果（不是真正的回复）'
  }
  return { ok: false, protocol: 'responses', model: models[0] || '', message, stopAll: false }
}

async function attemptImages(base: string, key: string, models: string[], deadline: number): Promise<Attempt> {
  let message = '请求未通过'
  for (const model of models.slice(0, 2)) {
    let res: HttpResult
    try {
      res = await postJson(base, key, '/images/generations', {
        model,
        prompt: IMAGE_PROMPT,
        n: 1,
        size: '1024x1024',
      }, deadline)
    } catch (err) {
      return { ok: false, protocol: 'images_generations', model, message: (err as Error).message || '无法连接该 API 地址', stopAll: false }
    }
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, protocol: 'images_generations', model, message: classifyFailure(res.status, res.contentType, res.text), stopAll: res.status === 401 || res.status === 403 || res.status === 429 }
    }
    if (looksHtml(res.contentType, res.text)) {
      return { ok: false, protocol: 'images_generations', model, message: '上游返回了网页而不是 API 响应，API 地址可能不正确', stopAll: false }
    }
    const payload = parseJson(res.text)
    if (!payload || typeof payload !== 'object') {
      return { ok: false, protocol: 'images_generations', model, message: '上游返回的不是 JSON，接口地址可能不正确', stopAll: false }
    }
    const first = Array.isArray(payload.data) && payload.data.length ? payload.data[0] : null
    if (first && typeof first === 'object') {
      const b64 = typeof first.b64_json === 'string' ? first.b64_json : ''
      if (b64.length >= 1000) {
        try {
          const raw = Buffer.from(b64, 'base64')
          if (raw.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
            || (raw[0] === 0xff && raw[1] === 0xd8 && raw[2] === 0xff)
            || raw.subarray(0, 4).toString('latin1') === 'GIF8'
            || (raw.subarray(0, 4).toString('latin1') === 'RIFF' && raw.subarray(8, 12).toString('latin1') === 'WEBP')) {
            return { ok: true, protocol: 'images_generations', model, message: `请求成功：模型 ${model} 返回了真实图片（images/generations）`, stopAll: true }
          }
        } catch { /* invalid base64 */ }
      }
      if (typeof first.url === 'string' && /^https?:\/\//i.test(first.url)) {
        return { ok: true, protocol: 'images_generations', model, message: `请求成功：模型 ${model} 返回了真实图片（images/generations）`, stopAll: true }
      }
    }
    message = '上游返回的不是有效图片数据'
  }
  return { ok: false, protocol: 'images_generations', model: models[0] || '', message, stopAll: false }
}

/**
 * Run one real, minimal upstream request with the fixed built-in prompt.
 * Never includes the key in messages / return values.
 */
export async function testTokenKey(input: {
  baseUrl: string
  key: string
  models?: unknown
}): Promise<TokenKeyProbeResult> {
  const started = Date.now()
  const key = String(input.key || '').trim()
  if (!key || /[\r\n]/.test(key)) {
    return { ok: false, protocol: '', model: '', message: '该 Key 数据不完整，无法发送请求', duration_ms: 0 }
  }
  const bases = candidateBases(input.baseUrl)
  if (!bases.length) {
    return { ok: false, protocol: '', model: '', message: 'API 地址格式不正确', duration_ms: Date.now() - started }
  }
  const models = cleanModelList(input.models)
  const imageModels = models.filter(isImageModel)
  const chatModels = models.filter((m) => !isImageModel(m))
  const deadline = started + REQUEST_DEADLINE_MS
  let lastMessage = '请求未通过'
  let lastProtocol = ''
  let lastModel = ''

  for (const base of bases) {
    if (!chatModels.length && imageModels.length) {
      const img = await attemptImages(base, key, imageModels, deadline)
      lastMessage = img.message
      lastProtocol = img.protocol
      lastModel = img.model
      if (img.ok) return { ok: true, protocol: img.protocol, model: img.model, message: img.message, duration_ms: Date.now() - started }
      if (img.stopAll) break
      continue
    }

    const chatModelList = chatModels.length ? chatModels : FALLBACK_CHAT_MODELS
    let host = ''
    try { host = new URL(base).hostname.toLowerCase() } catch { /* noop */ }
    const preferResponses = host === 'openminds.one' || host.endsWith('.openminds.one')
    let chatAttempt: Attempt = { ok: false, protocol: 'chat_completions', model: '', message: '', stopAll: false }
    if (!preferResponses) {
      chatAttempt = await attemptChat(base, key, chatModelList, deadline)
      if (chatAttempt.ok) return { ok: true, protocol: chatAttempt.protocol, model: chatAttempt.model, message: chatAttempt.message, duration_ms: Date.now() - started }
      lastMessage = chatAttempt.message
      lastProtocol = chatAttempt.protocol
      lastModel = chatAttempt.model
      if (chatAttempt.stopAll) break
    }

    if (preferResponses || chatAttempt.fallbackResponses) {
      const resAttempt = await attemptResponses(base, key, chatModelList, deadline)
      if (resAttempt.ok) return { ok: true, protocol: resAttempt.protocol, model: resAttempt.model, message: resAttempt.message, duration_ms: Date.now() - started }
      lastMessage = resAttempt.message
      lastProtocol = resAttempt.protocol
      lastModel = resAttempt.model
      if (resAttempt.stopAll) break
    }

    if (imageModels.length) {
      const img = await attemptImages(base, key, imageModels, deadline)
      if (img.ok) return { ok: true, protocol: img.protocol, model: img.model, message: img.message, duration_ms: Date.now() - started }
      lastMessage = img.message
      lastProtocol = img.protocol
      lastModel = img.model
      if (img.stopAll) break
    }
  }

  return {
    ok: false,
    protocol: lastProtocol,
    model: lastModel,
    message: lastMessage || '请求未通过',
    duration_ms: Date.now() - started,
  }
}
