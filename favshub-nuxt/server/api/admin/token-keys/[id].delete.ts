/**
 * DELETE /api/admin/token-keys/:id — 管理端删除福利 Key（2026-12-21）
 *
 * 用途：清理失效 Key / 手动添加录错的 Key。管理员 JWT 鉴权（requireAdmin）。
 * 同时删 token_key_votes（该表无外键，不会自动级联）。
 * 不区分「不存在」与「已删」以外的状态：删不到一律 404。
 */
import { createError, defineEventHandler, getRouterParam } from 'h3'
import { getRawDb } from '../../../database'
import { requireAdmin } from '../../../utils/auth'
import { deleteKeyVotesForKeys } from '../../../utils/key-votes'

export default defineEventHandler((event) => {
  requireAdmin(event)

  const id = getRouterParam(event, 'id') || ''
  if (!/^[\w-]{1,80}$/.test(id)) {
    throw createError({ statusCode: 400, data: { error: 'id 格式非法' } })
  }

  const db = getRawDb()
  const row = db.prepare('SELECT id FROM token_keys WHERE id = ?').get(id) as { id: string } | undefined
  if (!row) throw createError({ statusCode: 404, data: { error: 'Key 不存在' } })

  db.transaction(() => {
    db.prepare('DELETE FROM token_keys WHERE id = ?').run(id)
    deleteKeyVotesForKeys(db, [id])
  })()

  return { success: true, deleted: 1, id }
})
