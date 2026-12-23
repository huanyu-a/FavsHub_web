/**
 * POST /api/assistant/chat — 站内 AI 智能客服对话（开放给游客，限流保护）
 *
 * Body: { messages: [{ role: 'user' | 'assistant', content: string }] }
 * 只读检索：不执行任何数据库写操作、不接受 URL / 模型名参数。
 */
import { createError } from 'h3'
import { checkRateLimit, getClientIP } from '../../utils/rate-limit'
import {
  askAssistant,
  getAssistantConfig,
  isAssistantEnabled,
  type ChatMessage,
} from '../../utils/assistant-rag'

const MAX_MESSAGE_CHARS = 600
const MAX_HISTORY = 8

export default defineEventHandler(async (event) => {
  if (!isAssistantEnabled()) {
    setResponseStatus(event, 503)
    return { error: 'AI 助手暂未开启' }
  }

  const ip = getClientIP(event)
  // 三层限频：单 IP 每分钟 12 次、每小时 120 次；全站每分钟 80 次兜底防刷（保护免费模型配额）
  checkRateLimit(`assistant:ip:min:${ip}`, 12, 60_000)
  checkRateLimit(`assistant:ip:hour:${ip}`, 120, 60 * 60_000)
  checkRateLimit('assistant:global:min', 80, 60_000)

  let body: any
  try {
    body = await readBody(event)
  } catch {
    throw createError({ statusCode: 400, statusMessage: '请求体格式错误' })
  }

  const rawMessages = Array.isArray(body?.messages) ? body.messages : []
  const messages: ChatMessage[] = []
  for (const m of rawMessages.slice(-MAX_HISTORY)) {
    const role = m?.role === 'assistant' ? 'assistant' : m?.role === 'user' ? 'user' : null
    if (!role) continue
    const content = String(m?.content ?? '').trim().slice(0, MAX_MESSAGE_CHARS)
    if (!content) continue
    messages.push({ role, content })
  }

  const lastUser = [...messages].reverse().find((m) => m.role === 'user')
  if (!lastUser) {
    throw createError({ statusCode: 400, statusMessage: '请输入问题内容' })
  }

  const started = Date.now()
  try {
    const result = await askAssistant(messages)
    console.info(`[assistant] chat ok cost=${Date.now() - started}ms degraded=${result.degraded}`)
    return {
      reply: result.reply,
      sources: result.sources,
      degraded: result.degraded,
      model: result.model,
      embedModel: getAssistantConfig().embedModel,
    }
  } catch (err) {
    console.warn('[assistant] chat failed:', err instanceof Error ? err.message : String(err))
    setResponseStatus(event, 502)
    return { error: 'AI 服务暂时繁忙，请稍后重试，或直接浏览下方栏目。' }
  }
})
