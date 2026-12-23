/**
 * GET /api/admin/assistant/config — 读取 AI 助手配置（仅管理员）
 *
 * 安全：绝不返回完整 API Key 明文，只返回是否已配置、来源（database / env）与末 4 位掩码。
 */
import { requireAdmin } from '../../../utils/auth'
import { buildAssistantConfigPayload } from '../../../utils/assistant-rag'

export default defineEventHandler((event) => {
  requireAdmin(event)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return buildAssistantConfigPayload()
})
