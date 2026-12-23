/**
 * FavsHub 站内 AI 助手 —— RAG 检索与对话核心
 *
 * 数据边界（铁律）：只索引「游客可见」的公开数据，绝不读取私藏书签、私有提示词、
 * 隐藏/失效通告或福利 Key 明文（key_plain / key_hash / key_encrypted 根本不进 SELECT）。
 *
 * 向量模型：硅基流动免费模型 BAAI/bge-m3（1024 维），文本向量按内容 hash 持久化到
 * SQLite 表 assistant_vector_cache，重启不重算、增量只算变更项。
 * 对话模型：硅基流动免费模型 Qwen/Qwen2.5-7B-Instruct（与向量模型共用同一 API Key）。
 */
import crypto from 'node:crypto'
import type Database from 'better-sqlite3'
import { getRawDb } from '../database'
import { getConfig, getConfigInt } from './config'
import { redactKeyLike } from './key-redact'

export type AssistantDocKind = 'bookmark' | 'prompt' | 'deal' | 'key'

export interface AssistantDoc {
  id: string
  kind: AssistantDocKind
  title: string
  url: string
  text: string
  hash: string
}

export interface AssistantSource {
  kind: AssistantDocKind
  kindLabel: string
  title: string
  url: string
}

export interface AssistantConfig {
  apiKey: string
  baseUrl: string
  embedModel: string
  chatModel: string
}

export const KIND_LABELS: Record<AssistantDocKind, string> = {
  bookmark: '书签',
  prompt: '提示词',
  deal: 'Token 通告',
  key: '福利 Key',
}

const EMBED_BATCH_SIZE = 32
const EMBED_TEXT_MAX = 480
const REFRESH_INTERVAL_MS = 5 * 60 * 1000
const VECTOR_HIT_SCORE_MIN = 0.2

/** 允许的模型接口域名白名单（防后台误填内网地址造成 SSRF、防 Key 外泄到第三方） */
export const ALLOWED_ASSISTANT_HOSTS = ['api.siliconflow.cn', 'aiping.cn'] as const

export function normalizeAssistantBaseUrl(raw: unknown): string | null {
  const s = String(raw || '').trim().replace(/\/+$/, '')
  if (!s) return 'https://api.siliconflow.cn/v1'
  try {
    const u = new URL(s)
    if (u.protocol !== 'https:') return null
    const hostOk = (ALLOWED_ASSISTANT_HOSTS as readonly string[]).some(
      (h) => u.hostname === h || u.hostname.endsWith('.' + h),
    )
    if (!hostOk) return null
    return `${u.origin}${u.pathname}`.replace(/\/+$/, '')
  } catch {
    return null
  }
}

function readHotConfig(key: string): string {
  // getConfig 自带 try/catch（表未就绪/单测环境返回默认值），无内存缓存、写库即生效
  try {
    return (getConfig(key) || '').trim()
  } catch {
    return ''
  }
}

/** 读取助手配置：优先读后台 system_config 热配置，留空时回退环境变量（部署默认值） */
export function getAssistantConfig(): AssistantConfig {
  const apiKey = readHotConfig('assistant_api_key') || (process.env.NUXT_SILICONFLOW_API_KEY || '').trim()
  const rawBase = readHotConfig('assistant_base_url')
    || (process.env.NUXT_SILICONFLOW_BASE_URL || '').trim()
    || 'https://api.siliconflow.cn/v1'
  const baseUrl = normalizeAssistantBaseUrl(rawBase) || 'https://api.siliconflow.cn/v1'
  return {
    apiKey,
    baseUrl,
    embedModel: readHotConfig('assistant_embed_model')
      || (process.env.NUXT_ASSISTANT_EMBED_MODEL || '').trim()
      || 'BAAI/bge-m3',
    chatModel: readHotConfig('assistant_chat_model')
      || (process.env.NUXT_ASSISTANT_CHAT_MODEL || '').trim()
      || 'Qwen/Qwen2.5-7B-Instruct',
  }
}

export function isAssistantEnabled(): boolean {
  const flag = readHotConfig('assistant_enabled').toLowerCase()
  if (flag === 'false' || flag === '0') return false
  if ((process.env.NUXT_ASSISTANT_ENABLED || 'true').toLowerCase() === 'false' && !flag) return false
  return getAssistantConfig().apiKey.length > 10
}

export function isKeyAllowedInCorpus(): boolean {
  return readHotConfig('assistant_allow_keys').toLowerCase() !== 'false'
}

function hashText(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 24)
}

function clip(text: string, max: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}

function safeParseModels(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String).slice(0, 12)
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.map(String).slice(0, 12) : []
  } catch {
    return []
  }
}

/**
 * 加载公开语料。SQL 口径与对应公开列表接口保持一致：
 * - 书签：server/api/bookmarks/index.get.ts 的游客分支（管理员公开 + 文件夹未锁定 + label != ''）
 * - 提示词：server/api/prompts/index.get.ts 的游客分支（管理员公开 + 未软删 + 文件夹未锁定）
 * - Token 通告：publicVisibleClause()（state='published' 且未过期）
 * - 福利 Key：token-keys/index.get.ts（published + 非 dead + 指引行 24h 窗口，白名单字段）
 */
export function loadPublicDocs(db: Database.Database = getRawDb()): AssistantDoc[] {
  const docs: AssistantDoc[] = []
  const push = (d: Omit<AssistantDoc, 'hash'>) => {
    const text = clip(d.text, EMBED_TEXT_MAX)
    docs.push({ ...d, text, hash: hashText(`${d.title}\n${text}`) })
  }

  // 1) 书签
  const bookmarkRows = db.prepare(`
    WITH RECURSIVE locked_folders(id) AS (
      SELECT id FROM folders WHERE login_required = 1
      UNION
      SELECT f.id FROM folders f INNER JOIN locked_folders lf ON f.parent_id = lf.id
    )
    SELECT b.id, b.title, b.url,
           COALESCE(b.description, '') AS description,
           COALESCE(f.name, '') AS folder_name
    FROM bookmarks b
    LEFT JOIN folders f ON b.folder_id = f.id
    WHERE b.login_required = 0
      AND b.user_id IN (SELECT id FROM users WHERE is_admin = 1)
      AND b.label != ''
      AND (b.folder_id IS NULL OR b.folder_id NOT IN (SELECT id FROM locked_folders))
  `).all() as { id: number; title: string; url: string; description: string; folder_name: string }[]

  for (const r of bookmarkRows) {
    push({
      id: `bookmark:${r.id}`,
      kind: 'bookmark',
      title: r.title,
      url: r.url,
      text: `书签：${r.title}。分类：${r.folder_name || '未分类'}。简介：${r.description || '无'}。地址：${r.url}`,
    })
  }

  // 2) 提示词
  const promptRows = db.prepare(`
    WITH RECURSIVE locked_pf(id) AS (
      SELECT id FROM prompt_folders WHERE login_required = 1
      UNION
      SELECT pf.id FROM prompt_folders pf INNER JOIN locked_pf lp ON pf.parent_id = lp.id
    )
    SELECT p.id, p.title,
           COALESCE(p.description, '') AS description,
           COALESCE(p.content, '') AS content,
           COALESCE(pf.name, '') AS folder_name
    FROM prompts p
    LEFT JOIN prompt_folders pf ON p.folder_id = pf.id AND p.user_id = pf.user_id
    WHERE p.login_required = 0
      AND p.user_id IN (SELECT id FROM users WHERE is_admin = 1)
      AND p.deleted_at IS NULL
      AND (p.folder_id IS NULL OR p.folder_id NOT IN (SELECT id FROM locked_pf))
  `).all() as { id: string; title: string; description: string; content: string; folder_name: string }[]

  for (const r of promptRows) {
    push({
      id: `prompt:${r.id}`,
      kind: 'prompt',
      title: r.title,
      url: `/prompts/${encodeURIComponent(r.id)}`,
      text: `提示词：${r.title}。分类：${r.folder_name || '未分类'}。说明：${r.description || '无'}。内容摘要：${clip(r.content, 240)}`,
    })
  }

  // 3) Token 白嫖通告（含免费云服务器、免费域名、客户端额度）
  // SQL 与 server/utils/token-deals.ts 的 publicVisibleClause('d') 完全同口径
  // （state='published' 且未过期），内联以便本模块在纯 Node/Vitest 环境独立测试。
  const dealParams: any[] = ['published', Date.now()]
  const dealVis = ` AND d.state = ? AND (d.expires_at IS NULL OR d.expires_at > ?)`
  const dealRows = db.prepare(`
    SELECT d.id, d.provider, d.title, COALESCE(d.quota, '') AS quota,
           COALESCE(d.models, '[]') AS models, COALESCE(d.quality, '') AS quality,
           COALESCE(d.category, 'token') AS category, d.expires_at,
           COALESCE(d.note, '') AS note
    FROM token_deals d
    WHERE 1 = 1 ${dealVis}
  `).all(...dealParams) as {
    id: string; provider: string; title: string; quota: string; models: string
    quality: string; category: string; expires_at: number | null; note: string
  }[]

  const catLabel: Record<string, string> = {
    token: 'API 额度',
    cloud: '免费云服务器/VPS',
    domain: '免费域名',
    client: '客户端额度',
  }
  for (const r of dealRows) {
    const models = safeParseModels(r.models).join('、') || '未列出'
    const expireText = r.expires_at
      ? new Date(r.expires_at).toISOString().slice(0, 10)
      : '长期/未注明'
    const noteClean = redactKeyLike(String(r.note || ''))
    push({
      id: `deal:${r.id}`,
      kind: 'deal',
      title: r.title,
      url: `/tokens/${encodeURIComponent(r.id)}.html`,
      text: `免费额度通告：服务商 ${r.provider}，标题 ${r.title}。额度：${r.quota || '见详情'}。可用模型：${models}。分类：${catLabel[r.category] || r.category}。品质：${r.quality}。有效期至：${expireText}。说明：${clip(noteClean, 120)}`,
    })
  }

  // 4) 福利 Key（只索引白名单元数据，绝不索引任何 key 字段；可在后台关闭）
  if (isKeyAllowedInCorpus()) {
    const guideCutoff = Math.floor(Date.now() / 1000) - 24 * 3600
    const keyRows = db.prepare(`
      SELECT id, provider, models, verdict, vote_up, vote_down
      FROM token_keys
      WHERE deal_status = 'published' AND verdict != 'dead'
        AND (source != 'reply_visible_guide' OR first_seen_at > ?)
      LIMIT 300
    `).all(guideCutoff) as {
      id: string | number; provider: string; models: string; verdict: string
      vote_up: number; vote_down: number
    }[]

    const verdictLabel: Record<string, string> = {
      valid: '有效', quota: '额度耗尽', limited: '限次', unknown: '未知',
      restricted: '受限', blocked_by_waf: '被 WAF 拦截', endpoint_unsupported: '端点不支持', tls_invalid: 'TLS 异常',
    }
    for (const r of keyRows) {
      const models = safeParseModels(r.models).join('、') || '见页面'
      push({
        id: `key:${r.id}`,
        kind: 'key',
        title: `${r.provider || '共享'} 福利 Key`,
        url: '/tokens/keys',
        text: `共享福利 Key：服务商 ${r.provider || '未注明'}，可用模型 ${models}，探测状态 ${verdictLabel[r.verdict] || r.verdict}，社区投票 ${r.vote_up || 0} 可用 / ${r.vote_down || 0} 不可用。查看与复制请打开福利 Key 页面。`,
      })
    }
  }

  return docs
}

/* ───────────────────────── 向量存储与内存索引 ───────────────────────── */

interface VectorIndexState {
  docs: AssistantDoc[]
  vectors: Map<string, Float32Array>
  ready: boolean
  building: Promise<void> | null
  lastBuiltAt: number
  lastError: string
}

const state: VectorIndexState = {
  docs: [],
  vectors: new Map(),
  ready: false,
  building: null,
  lastBuiltAt: 0,
  lastError: '',
}

let timerStarted = false
let cacheTableReady = false

function ensureCacheTable(db: Database.Database) {
  if (cacheTableReady) return
  try {
    // 独立建表语句（不并入任何大 exec 块，遵守仓库迁移铁律）
    db.exec(`
      CREATE TABLE IF NOT EXISTS assistant_vector_cache (
        hash TEXT NOT NULL,
        model TEXT NOT NULL,
        vector TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (hash, model)
      )
    `)
    cacheTableReady = true
  } catch (err) {
    console.warn('[assistant] create vector cache table failed:', err)
  }
}

function l2Normalize(vec: number[] | Float32Array): Float32Array {
  const out = new Float32Array(vec.length)
  let sum = 0
  for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i]
  const norm = Math.sqrt(sum) || 1
  for (let i = 0; i < vec.length; i++) out[i] = vec[i] / norm
  return out
}

function serializeVec(vec: Float32Array): string {
  const rounded: number[] = new Array(vec.length)
  for (let i = 0; i < vec.length; i++) rounded[i] = Math.round(vec[i] * 10000) / 10000
  return JSON.stringify(rounded)
}

function deserializeVec(raw: string): Float32Array | null {
  try {
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr) || arr.length === 0) return null
    return new Float32Array(arr)
  } catch {
    return null
  }
}

async function fetchEmbeddings(texts: string[], cfg: AssistantConfig): Promise<Float32Array[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 40_000)
  try {
    const res = await fetch(`${cfg.baseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: cfg.embedModel, input: texts }),
      signal: controller.signal,
    })
    if (!res.ok) {
      throw new Error(`embedding http ${res.status}`)
    }
    const json = (await res.json()) as { data?: { embedding: number[] }[] }
    if (!Array.isArray(json.data) || json.data.length !== texts.length) {
      throw new Error('embedding 返回数量不匹配')
    }
    return json.data.map((d) => l2Normalize(d.embedding))
  } finally {
    clearTimeout(timer)
  }
}

export async function refreshVectorIndex(force = false): Promise<void> {
  const cfg = getAssistantConfig()
  if (!cfg.apiKey) return

  if (state.building) return state.building

  state.building = (async () => {
    const db = getRawDb()
    ensureCacheTable(db)
    const docs = loadPublicDocs(db)

    // 语料指纹未变化且非强制刷新时，跳过重算（只更新内存 docs 引用）
    const signature = crypto.createHash('sha256')
      .update(docs.map((d) => `${d.id}:${d.hash}`).join('|'))
      .digest('hex')
    if (!force && state.ready && signature === lastSignature) return

    const hashes = docs.map((d) => d.hash)
    const cached = new Map<string, Float32Array>()
    try {
      for (let i = 0; i < hashes.length; i += 200) {
        const chunk = hashes.slice(i, i + 200)
        const placeholders = chunk.map(() => '?').join(',')
        const rows = db.prepare(
          `SELECT hash, vector FROM assistant_vector_cache WHERE model = ? AND hash IN (${placeholders})`,
        ).all(cfg.embedModel, ...chunk) as { hash: string; vector: string }[]
        for (const r of rows) {
          const v = deserializeVec(r.vector)
          if (v) cached.set(r.hash, v)
        }
      }
    } catch {
      // 缓存读取失败不阻断主流程
    }

    const missing: { hash: string; text: string }[] = []
    const seenHash = new Set<string>()
    for (const d of docs) {
      if (cached.has(d.hash) || seenHash.has(d.hash)) continue
      seenHash.add(d.hash)
      missing.push({ hash: d.hash, text: d.text })
    }

    for (let i = 0; i < missing.length; i += EMBED_BATCH_SIZE) {
      const batch = missing.slice(i, i + EMBED_BATCH_SIZE)
      try {
        const vectors = await fetchEmbeddings(batch.map((b) => b.text), cfg)
        const insert = db.prepare(
          'INSERT OR REPLACE INTO assistant_vector_cache (hash, model, vector, updated_at) VALUES (?, ?, ?, ?)',
        )
        const tx = db.transaction(() => {
          for (let j = 0; j < batch.length; j++) {
            insert.run(batch[j].hash, cfg.embedModel, serializeVec(vectors[j]), Date.now())
            cached.set(batch[j].hash, vectors[j])
          }
        })
        tx()
      } catch (err) {
        state.lastError = err instanceof Error ? err.message : String(err)
        console.warn('[assistant] embedding batch failed:', state.lastError)
        break
      }
      if (missing.length > EMBED_BATCH_SIZE) {
        await new Promise((r) => setTimeout(r, 250))
      }
    }

    const newVectors = new Map<string, Float32Array>()
    for (const d of docs) {
      const v = cached.get(d.hash)
      if (v) newVectors.set(d.id, v)
    }

    state.docs = docs
    state.vectors = newVectors
    state.lastBuiltAt = Date.now()
    state.ready = newVectors.size > 0
    lastSignature = state.ready ? signature : ''
  })()

  try {
    await state.building
  } finally {
    state.building = null
  }
}

let lastSignature = ''

export function ensureAssistantIndex(): void {
  const docs = loadPublicDocs()
  if (state.docs.length === 0) state.docs = docs
  if (!state.ready && !state.building && isAssistantEnabled()) {
    void refreshVectorIndex().catch(() => {})
  }
  if (!timerStarted && isAssistantEnabled()) {
    timerStarted = true
    const t = setInterval(() => {
      void refreshVectorIndex().catch(() => {})
    }, REFRESH_INTERVAL_MS)
    t.unref?.()
  }
}

/* ───────────────────────── 混合检索（向量 + 关键词） ───────────────────────── */

function tokenize(query: string): string[] {
  const tokens = new Set<string>()
  const lower = query.toLowerCase()
  const enWords = lower.match(/[a-z0-9][a-z0-9\-_.]{1,}/g) || []
  for (const w of enWords) tokens.add(w)

  const cnRuns = lower.match(/[一-龥]{2,}/g) || []
  for (const run of cnRuns) {
    if (run.length <= 4) tokens.add(run)
    for (let i = 0; i < run.length - 1; i++) {
      tokens.add(run.slice(i, i + 2))
    }
    // 常见停用 bigram 降噪
  }
  const stop = new Set(['什么', '怎么', '哪些', '一下', '帮我', '给我', '有没有', '推荐', '一个', '可以', '的', '有', '吗', '了', '我', '你', '是', '在', '找', '想', '能'])
  return [...tokens].filter((t) => !stop.has(t))
}

function keywordScore(query: string, doc: AssistantDoc): number {
  const tokens = tokenize(query)
  if (tokens.length === 0) return 0
  const title = doc.title.toLowerCase()
  const body = doc.text.toLowerCase()
  let score = 0
  for (const t of tokens) {
    if (!t || t.length < 2) continue
    if (title.includes(t)) score += t.length >= 3 ? 4 : 2
    else if (body.includes(t)) score += 1
  }
  // 完整查询子串命中额外加权
  const qTrim = query.trim().toLowerCase()
  if (qTrim.length >= 2 && title.includes(qTrim)) score += 8
  return score
}

export interface SearchResult {
  doc: AssistantDoc
  score: number
}

export async function hybridSearch(query: string, topN = 10): Promise<SearchResult[]> {
  const cfg = getAssistantConfig()
  ensureAssistantIndex()

  const docs = state.docs.length > 0 ? state.docs : loadPublicDocs()
  const kwScores = new Map<string, number>()
  let maxKw = 0
  for (const d of docs) {
    const s = keywordScore(query, d)
    if (s > 0) {
      kwScores.set(d.id, s)
      if (s > maxKw) maxKw = s
    }
  }

  const vecScores = new Map<string, number>()
  if (cfg.apiKey) {
    try {
      const [qVec] = await fetchEmbeddings([query.slice(0, 400)], cfg)
      for (const d of docs) {
        const v = state.vectors.get(d.id)
        if (!v || v.length !== qVec.length) continue
        let dot = 0
        for (let i = 0; i < v.length; i++) dot += v[i] * qVec[i]
        if (dot >= VECTOR_HIT_SCORE_MIN) vecScores.set(d.id, dot)
      }
    } catch {
      // 向量查询失败时降级为纯关键词检索
    }
  }

  const scored: SearchResult[] = []
  for (const d of docs) {
    const vecPart = (vecScores.get(d.id) || 0) * 3
    const kwPart = maxKw > 0 ? ((kwScores.get(d.id) || 0) / maxKw) * 2.5 : 0
    const total = vecPart + kwPart
    if (total > 0) scored.push({ doc: d, score: total })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, topN)
}

/* ───────────────────────── 对话生成（LLM + 降级兜底） ───────────────────────── */

export function buildFallbackReply(query: string, docs: AssistantDoc[]): string {
  if (docs.length === 0) {
    return '抱歉，我暂时没在本站公开资料里找到直接匹配的内容。你可以换个关键词试试，或者直接浏览：\n- [Token 白嫖通告](/tokens)（免费 API 额度 / 免费服务器）\n- [提示词 PromptPro](/prompts)\n- [精选集市场](/collections)'
  }
  const top = docs.slice(0, 6)
  const lines = ['为你检索到以下与本站相关的资料，点击可直达查看：', '']
  for (const d of top) {
    lines.push(`- **[${KIND_LABELS[d.kind]}]** [${d.title}](${d.url})`)
  }
  lines.push('', `想找更具体的「${clip(query, 40)}」，也可以点上方分类页进一步筛选。`)
  return lines.join('\n')
}

function buildSystemPrompt(docs: AssistantDoc[]): string {
  const contextBlock = docs.length > 0
    ? docs.map((d, i) => `[资料 ${i + 1}]（${KIND_LABELS[d.kind]}）标题：${d.title}\n链接：${d.url}\n内容：${d.text}`).join('\n\n')
    : '（本次未检索到相关资料）'

  return [
    '你是 FavsHub 网站的「AI 智能助手」，负责站内导览和咨询。',
    '你的职责：根据下面检索到的本站公开资料，帮助访客找到合适的书签网站、AI 提示词、免费 Token 额度/云服务器渠道或共享福利 Key。',
    '要求：',
    '1. 只依据给定资料回答，不要编造额度数字、有效期或链接；资料不足时坦承说明，并推荐相近的资料或相关栏目。若用户明确找某个特定系统或工具而资料里没有，直接说明「未在公开资料中找到」，不要硬推不相干的条目。',
    '2. 推荐具体条目时，使用 Markdown 链接格式，链接地址必须严格取自资料里的「链接」字段（例如 [硅基流动](https://...) 或 [查看详情](/tokens/deal_xxx.html)）。',
    '3. 回复简洁清晰，先给结论，再用 3～6 个要点列出推荐项；每条附一句话理由。不要复述整段资料原文。',
    '4. 福利 Key 不要在对话里编造完整 Key 字符串，引导用户去 /tokens/keys 页面复制。',
    '5. 如果用户只是打招呼或问与站内资料无关的常识问题，礼貌回应并提示你可以帮找书签、提示词和免费 Token 渠道。',
    '',
    '=== 本站检索到的公开资料 ===',
    contextBlock,
  ].join('\n')
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

function toSources(docs: AssistantDoc[], limit = 8): AssistantSource[] {
  const sources: AssistantSource[] = []
  const seenUrl = new Set<string>()
  for (const d of docs) {
    if (seenUrl.has(d.url)) continue
    seenUrl.add(d.url)
    sources.push({ kind: d.kind, kindLabel: KIND_LABELS[d.kind], title: d.title, url: d.url })
    if (sources.length >= limit) break
  }
  return sources
}

/** 纯本地检索兜底（不依赖任何外部 API，永不抛错、永不 5xx） */
export function localOnlyAssistant(query: string): {
  reply: string
  sources: AssistantSource[]
  degraded: boolean
  model: string
} {
  const docs = loadPublicDocs()
    .map((doc) => ({ doc, s: keywordScore(query, doc) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 10)
    .map((x) => x.doc)
  const cfg = getAssistantConfig()
  return {
    reply: buildFallbackReply(query, docs),
    sources: toSources(docs, 6),
    degraded: true,
    model: cfg.chatModel,
  }
}

export async function askAssistant(history: ChatMessage[]): Promise<{
  reply: string
  sources: AssistantSource[]
  degraded: boolean
  model: string
}> {
  const cfg = getAssistantConfig()
  const lastUser = [...history].reverse().find((m) => m.role === 'user')
  const query = lastUser ? lastUser.content.trim() : ''
  if (!cfg.apiKey) {
    return localOnlyAssistant(query)
  }

  const topK = Math.min(20, Math.max(5, getConfigInt('assistant_top_k', 10) || 10))
  const results = await hybridSearch(query, topK)
  const docs = results.map((r) => r.doc)
  const sources = toSources(docs, 8)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 55_000)
  try {
    const apiMessages: { role: string; content: string }[] = [
      { role: 'system', content: buildSystemPrompt(docs) },
      ...history.slice(-6).map((m) => ({ role: m.role, content: clip(m.content, 800) })),
    ]
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: cfg.chatModel,
        messages: apiMessages,
        temperature: 0.3,
        max_tokens: 900,
        stream: false,
      }),
      signal: controller.signal,
    })
    if (!res.ok) {
      throw new Error(`chat http ${res.status}`)
    }
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] }
    const reply = (json.choices?.[0]?.message?.content || '').trim()
    if (!reply) throw new Error('empty reply')
    return { reply, sources, degraded: false, model: cfg.chatModel }
  } catch {
    return {
      reply: buildFallbackReply(query, docs),
      sources: sources.slice(0, 6),
      degraded: true,
      model: cfg.chatModel,
    }
  } finally {
    clearTimeout(timer)
  }
}

/** 配置变更后重置内存签名并后台重建向量索引（不清 SQLite 缓存，仅重算变化部分） */
export function resetIndexAndRebuild(): void {
  lastSignature = ''
  if (isAssistantEnabled()) {
    void refreshVectorIndex(true).catch(() => {})
  }
}

function maskKey(key: string): string {
  if (!key) return ''
  return key.length > 8 ? `${key.slice(0, 3)}****${key.slice(-4)}` : '****'
}

export function buildAssistantConfigPayload() {
  const dbKey = readHotConfig('assistant_api_key')
  const envKey = (process.env.NUXT_SILICONFLOW_API_KEY || '').trim()
  const effective = getAssistantConfig()
  const enabledFlag = readHotConfig('assistant_enabled').toLowerCase()
  const allowKeysFlag = readHotConfig('assistant_allow_keys').toLowerCase()
  const topKNum = Number(readHotConfig('assistant_top_k') || 10)

  return {
    enabled: enabledFlag !== 'false' && enabledFlag !== '0',
    effectiveEnabled: isAssistantEnabled(),
    hasApiKey: !!effective.apiKey,
    apiKeySource: dbKey ? 'database' : envKey ? 'env' : 'none',
    apiKeyMasked: maskKey(dbKey || envKey),
    baseUrl: effective.baseUrl,
    embedModel: effective.embedModel,
    chatModel: effective.chatModel,
    allowKeys: allowKeysFlag !== 'false' && allowKeysFlag !== '0',
    topK: Number.isInteger(topKNum) ? Math.min(20, Math.max(5, topKNum)) : 10,
    status: getAssistantStatus(),
  }
}

export function getAssistantStatus() {
  const cfg = getAssistantConfig()
  return {
    enabled: isAssistantEnabled(),
    ready: state.ready,
    indexedDocs: state.docs.length,
    vectorizedDocs: state.vectors.size,
    building: !!state.building,
    embedModel: cfg.embedModel,
    chatModel: cfg.chatModel,
    baseUrl: cfg.baseUrl,
  }
}
