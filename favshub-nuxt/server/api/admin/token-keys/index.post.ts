/**
 * POST /api/admin/token-keys — 管理端「手动添加 Key」（2026-12-21）
 *
 * 页面 /tokens/keys 的管理员入口：填服务商、API 地址、明文 Key、模型、状态，
 * 落到 token_keys（source='manual'、deal_status='published'）。
 *
 * 鉴权：requireAdmin（JWT cookie / Bearer，非 PAT 通道）；明文 Key 不进日志与响应。
 * 复用 upsertTokenKey 的校验与落库（按 key_hash+base_url 去重），本文件只做
 * 明文 → key_hash / key_masked 的转换与入参校验。
 */
import { createHash } from 'node:crypto'
import { createError, readBody } from 'h3'
import { getRawDb } from '../../../database'
import { requireAdmin } from '../../../utils/auth'
import { upsertTokenKey } from '../../../utils/ai-service'

/** 展示用脱敏：前 6 + 等长 * + 后 4（与 crawler crypto.mask 同形）；过短则全遮 */
function maskKey(plain: string): string {
  if (plain.length <= 10) return '*'.repeat(plain.length)
  return `${plain.slice(0, 6)}${'*'.repeat(plain.length - 10)}${plain.slice(-4)}`
}

function str(v: unknown): string {
  return String(v ?? '').trim()
}

/** 只放行 http(s) 链接（空串允许），与前端 safeSourceUrl 同口径 */
function httpUrlOrEmpty(raw: string): string {
  if (!raw) return ''
  try {
    const u = new URL(raw)
    return u.protocol === 'http:' || u.protocol === 'https:' ? raw : ''
  } catch {
    return ''
  }
}

export default defineEventHandler(async (event) => {
  const user = requireAdmin(event)
  const body = await readBody(event).catch(() => ({}))

  const keyPlain = str(body?.key_plain)
  if (!keyPlain) throw createError({ statusCode: 400, data: { error: '请填写 API Key' } })
  if (keyPlain.length > 200) throw createError({ statusCode: 400, data: { error: 'API Key 不能超过 200 字' } })
  if (/\s/.test(keyPlain)) throw createError({ statusCode: 400, data: { error: 'API Key 不能包含空白字符' } })

  const rawBase = str(body?.base_url).replace(/\/+$/, '')
  let parsed: URL
  try {
    parsed = new URL(rawBase)
  } catch {
    throw createError({ statusCode: 400, data: { error: 'API 地址格式非法，需为 http(s) URL' } })
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw createError({ statusCode: 400, data: { error: 'API 地址仅支持 http(s)' } })
  }

  const provider = str(body?.provider) || parsed.hostname
  if (!provider) throw createError({ statusCode: 400, data: { error: '请填写服务商名称' } })

  const modelsRaw = Array.isArray(body?.models)
    ? body.models
    : str(body?.models).split(/[,，\n]/)
  const models = modelsRaw.map((m: unknown) => str(m)).filter(Boolean).slice(0, 20)

  const verdict = str(body?.verdict) || 'valid'
  if (!['valid', 'unknown', 'limited', 'quota'].includes(verdict)) {
    throw createError({ statusCode: 400, data: { error: '状态取值非法' } })
  }

  const nowSec = Math.floor(Date.now() / 1000)
  const payload = {
    key_hash: createHash('sha256').update(keyPlain, 'utf8').digest('hex'),
    key_masked: maskKey(keyPlain),
    key_plain: keyPlain,
    base_url: rawBase,
    provider,
    models,
    source: 'manual',
    source_id: 'manual',
    source_url: httpUrlOrEmpty(str(body?.source_url)),
    source_title: str(body?.source_title).slice(0, 200),
    confidence: 'high',
    verdict,
    first_seen_at: nowSec,
    last_probe_at: nowSec,
    note: str(body?.note).slice(0, 500),
  }

  const result = upsertTokenKey(getRawDb(), user.id, payload)
  return { success: true, ...result }
})
