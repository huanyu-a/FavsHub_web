/**
 * GET /api/assistant/status — AI 助手状态（公开只读，不含任何密钥）
 *
 * 前端据此决定是否渲染右下角智能客服小窗：未配置 Key 或总开关关闭时隐藏入口。
 */
import { getAssistantStatus, isAssistantEnabled, refreshVectorIndex } from '../../utils/assistant-rag'

export default defineEventHandler((event) => {
  // 状态接口禁止共享缓存（配置开关变更需立即生效）
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const enabled = isAssistantEnabled()
  if (enabled) {
    // 首次有访客访问时后台预热向量索引（不阻塞响应）
    void refreshVectorIndex().catch(() => {})
  }
  return getAssistantStatus()
})
