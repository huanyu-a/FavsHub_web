/**
 * PUT /api/admin/assistant/config — 保存 AI 助手配置到 system_config（仅管理员，热生效）
 *
 * 规则：
 * - 鉴权（requireAdmin）在任何参数解析之前；
 * - apiKey 留空 / 不传 = 不修改；传 '__CLEAR__' = 清除库中 Key（回退环境变量）；
 * - baseUrl 仅允许硅基流动与 AI Ping 官方 HTTPS 域名（防 SSRF 与 Key 外泄）；
 * - 写库后立即热生效；向量模型或接口地址变更时自动后台重建索引。
 */
import { createError } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { getRawDb } from '../../../database'
import {
  buildAssistantConfigPayload,
  normalizeAssistantBaseUrl,
  resetIndexAndRebuild,
} from '../../../utils/assistant-rag'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  let body: any
  try {
    body = await readBody(event)
  } catch {
    throw createError({ statusCode: 400, message: '请求体格式错误', data: { error: '请求体格式错误' } })
  }

  const bad = (msg: string) => createError({ statusCode: 400, message: msg, data: { error: msg } })

  const updates: Record<string, string> = {}

  if (typeof body?.enabled === 'boolean') {
    updates.assistant_enabled = body.enabled ? 'true' : 'false'
  }
  if (typeof body?.allowKeys === 'boolean') {
    updates.assistant_allow_keys = body.allowKeys ? 'true' : 'false'
  }
  if (body?.topK !== undefined) {
    const n = Number(body.topK)
    if (!Number.isInteger(n) || n < 5 || n > 20) {
      throw bad('召回资料条数须为 5～20 的整数')
    }
    updates.assistant_top_k = String(n)
  }
  if (body?.baseUrl !== undefined) {
    const norm = normalizeAssistantBaseUrl(body.baseUrl)
    if (!norm) {
      throw bad('接口地址仅支持硅基流动（api.siliconflow.cn）或 AI Ping（aiping.cn）的 https 地址')
    }
    updates.assistant_base_url = norm
  }
  if (body?.embedModel !== undefined) {
    const m = String(body.embedModel || '').trim()
    if (!m || m.length > 100 || !/^[\w./:-]+$/.test(m)) {
      throw bad('向量模型名称格式不正确')
    }
    updates.assistant_embed_model = m
  }
  if (body?.chatModel !== undefined) {
    const m = String(body.chatModel || '').trim()
    if (!m || m.length > 100 || !/^[\w./:-]+$/.test(m)) {
      throw bad('对话模型名称格式不正确')
    }
    updates.assistant_chat_model = m
  }
  if (typeof body?.apiKey === 'string' && body.apiKey.trim() !== '') {
    const k = body.apiKey.trim()
    if (k === '__CLEAR__') {
      updates.assistant_api_key = ''
    } else {
      if (k.length < 10 || /[\r\n\s]/.test(k)) {
        throw bad('API Key 格式不正确（不应包含空格或换行）')
      }
      updates.assistant_api_key = k
    }
  }

  const db = getRawDb()
  const upsert = db.prepare('INSERT OR REPLACE INTO system_config (key, value, updated_at) VALUES (?, ?, ?)')
  const tx = db.transaction(() => {
    for (const [key, value] of Object.entries(updates)) {
      upsert.run(key, value, Date.now())
    }
  })
  tx()

  // 模型、接口或 Key 变化后自动刷新索引（热生效）
  resetIndexAndRebuild()

  setResponseHeader(event, 'Cache-Control', 'no-store')
  return buildAssistantConfigPayload()
})
