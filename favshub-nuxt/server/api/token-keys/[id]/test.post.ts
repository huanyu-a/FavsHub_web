/**
 * POST /api/token-keys/:id/test — 卡片底部「请求一次」。
 *
 * 用该行的 key/base_url/models 在服务端发一次真实的最小生成请求（请求内容
 * 由系统内置，不接受客户端 prompt）：
 *   - chat/completions：要求回复包含 pong；
 *   - Responses 流式：要求收到 response.completed 且输出包含 pong；
 *   - 图片模型（gpt-image-* 等）：要求 images/generations 返回真实图片数据。
 *
 * 通过时把该行标回 valid 并更新 last_probe_at。失败只返回可读原因，不因一次
 * 网络抖动/上游限流就撤销状态（正式撤销仍由爬虫复探状态机负责）。
 *
 * 安全：无登录即可用（和复制、投票同属公开能力），因此有 IP + key 双层限频、
 * 同 key 并发互斥；出站复用了 fetch-models 的 DNS 固定 + 内网地址拦截护栏。
 */
import { createError, defineEventHandler, getRouterParam, setHeader } from 'h3'
import { getRawDb } from '../../../database'
import { getClientIP, checkRateLimit } from '../../../utils/rate-limit'
import { testTokenKey } from '../../../utils/token-key-test'

const NOT_FOUND_MESSAGE = 'Key 不存在或已下架'
const TEST_PER_IP_PER_MINUTE = 10
const TEST_PER_KEY_PER_MINUTE = 6
const RATE_WINDOW_MS = 60_000

// One probe at a time per key (the upstream key quota is shared by all visitors).
const inFlight = new Set<string>()

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store, no-cache, must-revalidate, private')
  setHeader(event, 'Vary', 'Cookie')

  const id = getRouterParam(event, 'id') || ''
  if (!/^[\w-]{1,80}$/.test(id)) {
    throw createError({ statusCode: 400, data: { error: 'id 格式非法' } })
  }

  const row = getRawDb().prepare(
    'SELECT key_plain, base_url, models, deal_status, verdict, source'
    + ' FROM token_keys WHERE id = ?',
  ).get(id) as {
    key_plain: string | null
    base_url: string | null
    models: string | null
    deal_status: string
    verdict: string
    source: string
  } | undefined

  if (!row
    || row.deal_status !== 'published'
    || row.verdict === 'dead'
    || row.source === 'reply_visible_guide') {
    throw createError({ statusCode: 404, data: { error: NOT_FOUND_MESSAGE } })
  }

  const key = String(row.key_plain || '').trim()
  const baseUrl = String(row.base_url || '').trim()
  if (!key || !baseUrl) {
    throw createError({ statusCode: 404, data: { error: NOT_FOUND_MESSAGE } })
  }

  const ip = getClientIP(event)
  checkRateLimit(`token_key_test:ip:${ip}`, TEST_PER_IP_PER_MINUTE, RATE_WINDOW_MS)
  checkRateLimit(`token_key_test:key:${id}`, TEST_PER_KEY_PER_MINUTE, RATE_WINDOW_MS)
  if (inFlight.has(id)) {
    throw createError({ statusCode: 429, data: { error: '该 Key 正在请求中，请稍后再试' } })
  }

  let models: unknown = []
  try {
    models = row.models ? JSON.parse(row.models) : []
  } catch {
    models = []
  }

  inFlight.add(id)
  try {
    const result = await testTokenKey({ baseUrl, key, models })

    if (result.ok) {
      const now = Math.floor(Date.now() / 1000)
      try {
        getRawDb().prepare(
          "UPDATE token_keys SET verdict = 'valid', consecutive_failures = 0, last_probe_at = ?, updated_at = ? WHERE id = ?",
        ).run(now, now, id)
      } catch {
        // A best-effort status write must not turn a passing probe into an error response.
      }
    }

    return { success: true, ...result }
  } finally {
    inFlight.delete(id)
  }
})
