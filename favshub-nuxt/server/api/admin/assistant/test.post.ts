/**
 * POST /api/admin/assistant/test — 测试模型连通性或重建索引（仅管理员）
 *
 * Body: { action?: 'test' | 'reindex', apiKey?: string, baseUrl?: string, embedModel?: string, chatModel?: string }
 * - action='test'（默认）：用当前已保存配置（可用 body 覆盖临时值测试新 Key，不落库）分别测一次向量与对话；
 * - action='reindex'：强制刷新向量索引。
 */
import { createError } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import {
  getAssistantConfig,
  normalizeAssistantBaseUrl,
  resetIndexAndRebuild,
  getAssistantStatus,
} from '../../../utils/assistant-rag'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  let body: any = {}
  try {
    body = (await readBody(event)) || {}
  } catch {
    body = {}
  }

  if (body.action === 'reindex') {
    resetIndexAndRebuild()
    return { action: 'reindex', started: true, status: getAssistantStatus() }
  }

  const cfg = getAssistantConfig()
  const tmpKey = typeof body.apiKey === 'string' && body.apiKey.trim() && body.apiKey.trim() !== '__CLEAR__'
    ? body.apiKey.trim()
    : cfg.apiKey
  const tmpBase = body.baseUrl ? normalizeAssistantBaseUrl(body.baseUrl) : cfg.baseUrl
  const embedModel = String(body.embedModel || cfg.embedModel).trim()
  const chatModel = String(body.chatModel || cfg.chatModel).trim()

  if (!tmpBase) {
    throw createError({ statusCode: 400, message: '接口地址不合法', data: { error: '接口地址不合法' } })
  }
  if (!tmpKey) {
    return { action: 'test', ok: false, message: '尚未配置 API Key，请先在上方填写并保存', embed: { ok: false }, chat: { ok: false } }
  }

  const testEmbed = async () => {
    const t0 = Date.now()
    try {
      const res = await fetch(`${tmpBase}/embeddings`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tmpKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: embedModel, input: ['连接测试'] }),
        signal: AbortSignal.timeout(25_000),
      })
      if (!res.ok) return { ok: false, model: embedModel, latencyMs: Date.now() - t0, error: `HTTP ${res.status}（模型名或 Key 权限不正确）` }
      const j = (await res.json()) as { data?: { embedding?: number[] }[] }
      const dim = j.data?.[0]?.embedding?.length || 0
      return dim > 0
        ? { ok: true, model: embedModel, dim, latencyMs: Date.now() - t0 }
        : { ok: false, model: embedModel, latencyMs: Date.now() - t0, error: '返回为空向量' }
    } catch (err) {
      return { ok: false, model: embedModel, latencyMs: Date.now() - t0, error: err instanceof Error && err.name === 'TimeoutError' ? '连接超时' : '网络请求失败' }
    }
  }

  const testChat = async () => {
    const t0 = Date.now()
    try {
      const res = await fetch(`${tmpBase}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tmpKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: chatModel,
          messages: [{ role: 'user', content: '只回复两个字：正常' }],
          max_tokens: 20,
          temperature: 0,
        }),
        signal: AbortSignal.timeout(30_000),
      })
      if (!res.ok) return { ok: false, model: chatModel, latencyMs: Date.now() - t0, error: `HTTP ${res.status}（模型名或 Key 权限/余额不正确）` }
      const j = (await res.json()) as { choices?: { message?: { content?: string } }[] }
      const text = (j.choices?.[0]?.message?.content || '').trim()
      return { ok: !!text, model: chatModel, reply: text.slice(0, 50), latencyMs: Date.now() - t0 }
    } catch {
      return { ok: false, model: chatModel, latencyMs: Date.now() - t0, error: '连接超时或网络失败' }
    }
  }

  const [embed, chat] = await Promise.all([testEmbed(), testChat()])
  return { action: 'test', ok: embed.ok && chat.ok, embed, chat }
})
