/**
 * AI 数据操作 Service 层 —— `/api/ai/*` 与 `/api/mcp` 的**唯一**数据操作来源。
 *
 * 设计原则：
 *   1. **不接收 H3Event** —— 只接收 `(db, userId, ...)`，便于 REST 端点与 MCP tools 共用同一实现。
 *   2. **越权硬隔离** —— 所有 SQL 强制 `user_id = ?`；查不到统一返回 **404**（不泄露资源存在性）。
 *   3. **写操作可预演** —— 全部支持 `dry_run: true`，只返回将执行的变更而不落库。
 *   4. **批量有上限** —— 单请求最多 `AI_BATCH_LIMIT` 条，先全量校验再写入（避免部分成功）。
 *   5. **权限语义对齐 Web 端点** —— 非管理员写入强制 `login_required = 1`（私有）；
 *      prompts 只允许操作自己的（不允许 AI 触发管理员内容的审核流程）；
 *      token-deals 管理员发布即上线、普通用户进 pending。
 */
import { isSafeUrl, UNSAFE_URL_MESSAGE } from '../../utils/url-safety'
import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { createError } from 'h3'
import { normalizeUrl } from './bookmark-labels'
import { redactKeyLike, KEY_PREFIX_ALTERNATION } from './key-redact'
import { deleteKeyVotesForKeys } from './key-votes'
import {
  validateDealPayload,
  newDealId,
  escapeLike,
  DEAL_PATCHABLE,
  parseDealModels,
  parseFaq,
  readDealField,
  extractDealPatch,
  validateDealPatch,
  diffDealPatch,
  normalizeModels,
  softDeleteDeal,
  DEAL_FIELD_LABELS,
  isVerifyStale,
  verifyAgeDays,
  isStatePubliclyVisible,
} from './token-deals'
import { appendDealEvent } from './deal-events'
import { occupiesPinnedSlot, pinnedOrderPrefix, pinnedRankQuery } from './pinned-rank'
import {
  submitDealEdit,
  listDealEdits,
  listReviewableEdits,
  reviewDealEdit,
  withdrawDealEdit,
} from './deal-edits'
import { AI_BATCH_LIMIT } from './ai-auth'
import { parseAdminUsers } from './auth'

type DB = Database.Database

// ─── 通用工具 ───────────────────────────────────────────────────

/** 抛出统一格式的错误（`data.error` + `message` 双写，兼容 error-handler 与前端读取） */
function fail(statusCode: number, message: string): never {
  throw createError({ statusCode, message, data: { error: message } })
}

/**
 * 判断用户是否管理员。
 *
 * **必须与 Web 端 `requireAdmin` / `getAuthRole` 的判定顺序一致**：
 *   1. `NUXT_ADMIN_USERS` 环境变量名单（运维旁路，见 `server/utils/auth.ts`）
 *   2. 数据库 `users.is_admin`
 *
 * 本函数不接收 H3Event（Service 层需被 MCP 复用），故直接读 `process.env`。
 * 这与 Nuxt runtimeConfig 的 `NUXT_ADMIN_USERS` 覆盖来源同一处，语义等价。
 * 若只查库，环境变量管理员会被 AI 通道降级为非管理员（发布通告转 pending、
 * 无法删标签、写入被强制私有），与 Web 端行为不一致。
 */
export function isUserAdmin(db: DB, userId: number): boolean {
  const row = db.prepare('SELECT is_admin, username FROM users WHERE id = ?').get(userId) as
    { is_admin: number; username: string } | undefined
  if (!row) return false
  if (row.is_admin) return true
  return parseAdminUsers(process.env.NUXT_ADMIN_USERS).includes(row.username)
}

/** 把请求体归一化为待处理数组：`{items:[...]}` 或单个对象 */
function toItems(body: any): any[] {
  if (Array.isArray(body?.items)) return body.items
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    // 单个对象：排除仅含 dry_run 的空壳
    const keys = Object.keys(body).filter(k => k !== 'dry_run' && k !== 'confirm')
    if (keys.length === 0) return []
    return [body]
  }
  return []
}

/** 分页参数归一化 */
function paging(query: any, defaultLimit = 100, maxLimit = 500) {
  const limit = Math.max(1, Math.min(maxLimit, Number(query?.limit) || defaultLimit))
  const page = Math.max(1, Number(query?.page) || 1)
  return { limit, page, offset: (page - 1) * limit }
}

/** 校验并归一化整数 ID */
function toId(raw: unknown, label = 'ID'): number {
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= 0) fail(400, `${label} 非法`)
  return n
}

/** 校验文件夹归属（跨用户 → 403；不存在 → 400），与 Web 端点语义一致 */
function assertFolderOwnership(db: DB, userId: number, folderId: unknown) {
  if (folderId == null || folderId === '') return
  const folder = db.prepare('SELECT user_id FROM folders WHERE id = ?').get(folderId) as { user_id: number } | undefined
  if (!folder) fail(400, '目标文件夹不存在')
  if (folder.user_id !== userId) fail(403, '无权写入此文件夹')
}

/** URL 校验：长度 + 协议白名单（`utils/url-safety.ts` 唯一真源） */
function assertSafeUrl(url: string, maxLen = 2048) {
  if (url.length > maxLen) fail(400, `URL 最长 ${maxLen} 字符`)
  if (!isSafeUrl(url)) fail(400, UNSAFE_URL_MESSAGE)
}

// ════════════════════════════════════════════════════════════════
// 书签 bookmarks
// ════════════════════════════════════════════════════════════════

export function listBookmarks(db: DB, userId: number, query: any) {
  const { limit, page, offset } = paging(query)
  const where: string[] = ['b.user_id = ?']
  const params: any[] = [userId]

  if (query?.folder_id !== undefined && query.folder_id !== '' && query.folder_id !== 'all') {
    where.push('b.folder_id = ?')
    params.push(Number(query.folder_id))
  }
  if (query?.label !== undefined && query.label !== '') {
    where.push('b.label = ?')
    params.push(String(query.label))
  }
  if (query?.q) {
    const kw = escapeLike(String(query.q).trim())
    where.push(`(b.title LIKE ? ESCAPE '\\' OR b.url LIKE ? ESCAPE '\\')`)
    params.push(`%${kw}%`, `%${kw}%`)
  }

  const whereSql = where.join(' AND ')
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM bookmarks b WHERE ${whereSql}`).get(...params) as { c: number }).c
  const bookmarks = db.prepare(
    `SELECT b.*, f.name AS folder_name FROM bookmarks b
      LEFT JOIN folders f ON b.folder_id = f.id
      WHERE ${whereSql} ORDER BY b.created_at DESC LIMIT ? OFFSET ?`
  ).all(...params, limit, offset)

  return { bookmarks, pagination: { page, limit, total } }
}

export function createBookmarks(db: DB, userId: number, body: any) {
  const items = toItems(body)
  if (items.length === 0) fail(400, '请求体不能为空：需提供书签字段或 items 数组')
  if (items.length > AI_BATCH_LIMIT) fail(400, `单次最多创建 ${AI_BATCH_LIMIT} 条`)

  const isAdmin = isUserAdmin(db, userId)

  // 先全量校验，再落库 —— 避免部分成功
  const planned = items.map((it: any, i: number) => {
    const title = String(it?.title ?? '').trim()
    const url = String(it?.url ?? '').trim()
    if (!title || !url) fail(400, `第 ${i + 1} 条：title 与 url 均为必填`)
    if (title.length > 256) fail(400, `第 ${i + 1} 条：标题最长 256 字符`)
    assertSafeUrl(url)
    const icon = it?.icon != null ? String(it.icon) : null
    if (icon && icon.length > 2048) fail(400, `第 ${i + 1} 条：图标 URL 最长 2048 字符`)
    const description = String(it?.description ?? '')
    if (description.length > 2000) fail(400, `第 ${i + 1} 条：描述最长 2000 字符`)

    return {
      title,
      url: normalizeUrl(url),
      folder_id: it?.folder_id != null && it.folder_id !== '' ? Number(it.folder_id) : null,
      icon,
      description,
      // 可见性：管理员可自由选择；普通用户强制私有
      login_required: isAdmin ? (it?.login_required ? 1 : 0) : 1,
      // label：'' = 精选集公共池（仅管理员可显式写入），默认个人书签 'web'
      label: typeof it?.label === 'string' ? it.label : 'web',
      need_proxy: it?.need_proxy ? 1 : 0,
    }
  })

  for (const p of planned) assertFolderOwnership(db, userId, p.folder_id)

  if (body?.dry_run === true) {
    return { dry_run: true, planned_count: planned.length, changes: planned }
  }

  const now = Date.now()
  const created: any[] = []
  try {
    db.transaction(() => {
      const ins = db.prepare(
        `INSERT INTO bookmarks
          (user_id, title, url, folder_id, icon, description, sort_order, source, login_required, label, need_proxy, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'api', ?, ?, ?, ?, ?)`
      )
      for (const p of planned) {
        // 事务内取 MAX 防并发竞态产生重复 sort_order
        const maxOrder = db.prepare('SELECT MAX(sort_order) AS m FROM bookmarks WHERE user_id = ?').get(userId) as { m: number | null }
        const r = ins.run(userId, p.title, p.url, p.folder_id, p.icon, p.description,
          (maxOrder?.m || 0) + 1, p.login_required, p.label, p.need_proxy, now, now)
        created.push(db.prepare('SELECT * FROM bookmarks WHERE id = ?').get(r.lastInsertRowid))
      }
    })()
  } catch (err: any) {
    if (String(err?.message || '').includes('UNIQUE constraint failed')) {
      fail(409, '该 URL 的书签已存在（同一用户下 URL 唯一）')
    }
    throw err
  }

  return { created, count: created.length }
}

export function updateBookmark(db: DB, userId: number, rawId: unknown, body: any) {
  const id = toId(rawId, '书签 ID')
  const existing = db.prepare('SELECT * FROM bookmarks WHERE id = ? AND user_id = ?').get(id, userId) as any
  if (!existing) fail(404, '书签不存在')

  const isAdmin = isUserAdmin(db, userId)
  const patch: Record<string, any> = {}

  if (body?.title !== undefined) {
    const title = String(body.title).trim()
    if (!title) fail(400, '标题不能为空')
    if (title.length > 256) fail(400, '标题最长 256 字符')
    patch.title = title
  }
  if (body?.url !== undefined) {
    const url = String(body.url).trim()
    if (!url) fail(400, 'URL 不能为空')
    assertSafeUrl(url)
    patch.url = normalizeUrl(url)
  }
  if (body?.description !== undefined) {
    const description = String(body.description)
    if (description.length > 2000) fail(400, '描述最长 2000 字符')
    patch.description = description
  }
  if (body?.icon !== undefined) {
    const icon = body.icon == null ? null : String(body.icon)
    if (icon && icon.length > 2048) fail(400, '图标 URL 最长 2048 字符')
    patch.icon = icon
  }
  if (body?.folder_id !== undefined) {
    const fid = body.folder_id == null || body.folder_id === '' ? null : Number(body.folder_id)
    assertFolderOwnership(db, userId, fid)
    patch.folder_id = fid
  }
  if (body?.sort_order !== undefined) patch.sort_order = Number(body.sort_order) || 0
  if (body?.label !== undefined) patch.label = typeof body.label === 'string' ? body.label : ''
  if (body?.need_proxy !== undefined) patch.need_proxy = body.need_proxy ? 1 : 0
  if (body?.login_required !== undefined) {
    patch.login_required = isAdmin ? (body.login_required ? 1 : 0) : 1
  }

  if (Object.keys(patch).length === 0) fail(400, '没有提供任何可更新字段')

  if (body?.dry_run === true) {
    return { dry_run: true, target_id: id, changes: patch }
  }

  const now = Date.now()
  const sets = Object.keys(patch).map(k => `${k} = ?`)
  const values = Object.values(patch)
  try {
    db.prepare(`UPDATE bookmarks SET ${sets.join(', ')}, updated_at = ? WHERE id = ? AND user_id = ?`)
      .run(...values, now, id, userId)
  } catch (err: any) {
    if (String(err?.message || '').includes('UNIQUE constraint failed')) {
      fail(409, '该 URL 已被其他书签使用')
    }
    throw err
  }

  return { bookmark: db.prepare('SELECT * FROM bookmarks WHERE id = ?').get(id) }
}

export function deleteBookmark(db: DB, userId: number, rawId: unknown, body: any) {
  if (body?.confirm !== true) fail(400, '删除操作必须携带 confirm:true')
  const id = toId(rawId, '书签 ID')
  const row = db.prepare('SELECT * FROM bookmarks WHERE id = ? AND user_id = ?').get(id, userId) as any
  if (!row) fail(404, '书签不存在')

  if (body?.dry_run === true) return { dry_run: true, changes: { delete: { id: row.id, title: row.title, url: row.url } } }

  db.prepare('DELETE FROM bookmarks WHERE id = ? AND user_id = ?').run(id, userId)
  return { success: true, deleted: { id: row.id, title: row.title } }
}

// ════════════════════════════════════════════════════════════════
// 文件夹 folders
// ════════════════════════════════════════════════════════════════

export function listFolders(db: DB, userId: number, query: any) {
  const where = ['user_id = ?']
  const params: any[] = [userId]
  if (query?.q) {
    where.push(`name LIKE ? ESCAPE '\\'`)
    params.push(`%${escapeLike(String(query.q).trim())}%`)
  }
  const folders = db.prepare(
    `SELECT * FROM folders WHERE ${where.join(' AND ')}
      ORDER BY parent_id NULLS FIRST, sort_order`
  ).all(...params)
  return { folders, count: folders.length }
}

export function createFolder(db: DB, userId: number, body: any) {
  const name = String(body?.name ?? '').trim()
  if (!name) fail(400, '文件夹名称不能为空')
  if (name.length > 128) fail(400, '文件夹名称最长 128 字符')

  const parentId = body?.parent_id != null && body.parent_id !== '' ? Number(body.parent_id) : null
  if (parentId != null) {
    const parent = db.prepare('SELECT user_id FROM folders WHERE id = ?').get(parentId) as { user_id: number } | undefined
    if (!parent) fail(400, '父文件夹不存在')
    if (parent.user_id !== userId) fail(403, '无权在此文件夹下创建子文件夹')
  }

  const isAdmin = isUserAdmin(db, userId)
  const loginRequired = isAdmin ? (body?.login_required ? 1 : 0) : 1
  const icon = body?.icon != null ? String(body.icon) : null

  if (body?.dry_run === true) {
    return { dry_run: true, changes: { name, parent_id: parentId, login_required: loginRequired, icon } }
  }

  const maxOrder = db.prepare('SELECT MAX(sort_order) AS m FROM folders WHERE user_id = ?').get(userId) as { m: number | null }
  const now = Date.now()
  const r = db.prepare(
    'INSERT INTO folders (user_id, name, parent_id, sort_order, login_required, icon, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, name, parentId, (maxOrder?.m || 0) + 1, loginRequired, icon, now, now)

  return { folder: db.prepare('SELECT * FROM folders WHERE id = ?').get(r.lastInsertRowid) }
}

export function updateFolder(db: DB, userId: number, rawId: unknown, body: any) {
  const id = toId(rawId, '文件夹 ID')
  const folder = db.prepare('SELECT * FROM folders WHERE id = ? AND user_id = ?').get(id, userId) as any
  if (!folder) fail(404, '文件夹不存在')

  const patch: Record<string, any> = {}
  if (body?.name !== undefined) {
    const name = String(body.name).trim()
    if (!name) fail(400, '文件夹名称不能为空')
    if (name.length > 128) fail(400, '文件夹名称最长 128 字符')
    patch.name = name
  }
  if (body?.sort_order !== undefined) patch.sort_order = Number(body.sort_order) || 0
  if (body?.icon !== undefined) patch.icon = body.icon == null ? null : String(body.icon)
  if (body?.login_required !== undefined) patch.login_required = body.login_required ? 1 : 0

  if (body?.parent_id !== undefined) {
    const parentId = body.parent_id == null || body.parent_id === '' ? null : Number(body.parent_id)
    if (parentId != null) {
      const parent = db.prepare('SELECT user_id FROM folders WHERE id = ?').get(parentId) as { user_id: number } | undefined
      if (!parent) fail(400, '目标父文件夹不存在')
      if (parent.user_id !== userId) fail(403, '无权移动至此文件夹')
      // 循环引用检测
      let cur: number | null = parentId
      const visited = new Set<number>([id])
      while (cur !== null) {
        if (visited.has(cur)) fail(400, '不能将文件夹移动到其子文件夹下（循环引用）')
        visited.add(cur)
        const row = db.prepare('SELECT parent_id FROM folders WHERE id = ?').get(cur) as { parent_id: number | null } | undefined
        if (!row) break
        cur = row.parent_id
      }
    }
    patch.parent_id = parentId
  }

  if (Object.keys(patch).length === 0) fail(400, '没有提供任何可更新字段')
  if (body?.dry_run === true) return { dry_run: true, target_id: id, changes: patch }

  const sets = Object.keys(patch).map(k => `${k} = ?`)
  db.prepare(`UPDATE folders SET ${sets.join(', ')}, updated_at = ? WHERE id = ? AND user_id = ?`)
    .run(...Object.values(patch), Date.now(), id, userId)

  return { folder: db.prepare('SELECT * FROM folders WHERE id = ?').get(id) }
}

export function deleteFolder(db: DB, userId: number, rawId: unknown, body: any) {
  if (body?.confirm !== true) fail(400, '删除操作必须携带 confirm:true')
  const id = toId(rawId, '文件夹 ID')
  const folder = db.prepare('SELECT * FROM folders WHERE id = ? AND user_id = ?').get(id, userId) as any
  if (!folder) fail(404, '文件夹不存在')

  const affected = (db.prepare('SELECT COUNT(*) AS c FROM bookmarks WHERE folder_id = ?').get(id) as { c: number }).c
  if (body?.dry_run === true) {
    return { dry_run: true, changes: { delete_folder: { id: folder.id, name: folder.name }, affected_bookmarks: affected } }
  }

  // 与 Web 端点语义一致：书签解除归属（不删除），子文件夹上提
  db.transaction(() => {
    db.prepare('UPDATE bookmarks SET folder_id = NULL WHERE folder_id = ?').run(id)
    db.prepare('UPDATE folders SET parent_id = ? WHERE parent_id = ?').run(folder.parent_id, id)
    db.prepare('DELETE FROM folders WHERE id = ? AND user_id = ?').run(id, userId)
  })()

  return { success: true, deleted: { id: folder.id, name: folder.name }, detached_bookmarks: affected }
}

// ════════════════════════════════════════════════════════════════
// 提示词 prompts
// ════════════════════════════════════════════════════════════════

export function listPrompts(db: DB, userId: number, query: any) {
  const { limit, page, offset } = paging(query)
  const where: string[] = ['p.user_id = ?']
  const params: any[] = [userId]

  // ── 回收站（2026-10-31 补）─────────────────────────────────────
  // `recycle=1` 只返回**已软删除**的提示词，默认（省略）只返回未删除的。
  //
  // 为什么必须补：`/api/ai/describe` 与技能包 CHANGELOG 都写着
  //   「判断提示词是否在回收站：用 `GET /api/ai/prompts?recycle=1`」
  // 但本函数原先**硬编码** `p.deleted_at IS NULL`、根本没有 recycle 分支 ——
  // 外部 AI 照文档调用只会拿到空列表，而且不会报错，是那种「静默失效」的坑。
  // 字段字典是对外契约，承诺了能力就必须真有。
  //
  // AI 通道的隔离本就靠 `p.user_id = ?`（越权一律 404），所以这里两种模式
  // 都天然只能看到自己的 —— 与 Web 端 `?recycle=1` 的收紧口径一致。
  if (query?.recycle === '1' || query?.recycle === 'true' || query?.recycle === true) {
    where.push('p.deleted_at IS NOT NULL')
  } else {
    where.push('p.deleted_at IS NULL')
  }

  if (query?.folder_id !== undefined && query.folder_id !== '' && query.folder_id !== 'all') {
    where.push('p.folder_id = ?')
    params.push(String(query.folder_id))
  }
  if (query?.favorite === 'true' || query?.favorite === true) where.push('p.is_favorite = 1')
  if (query?.q) {
    const kw = escapeLike(String(query.q).trim())
    where.push(`(p.title LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')`)
    params.push(`%${kw}%`, `%${kw}%`)
  }

  const whereSql = where.join(' AND ')
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM prompts p WHERE ${whereSql}`).get(...params) as { c: number }).c
  const prompts = db.prepare(
    `SELECT p.id, p.title, p.description, p.content, p.folder_id, p.is_favorite, p.login_required,
            p.version_count, p.current_version, p.usage_count, p.created_at, p.updated_at
       FROM prompts p WHERE ${whereSql} ORDER BY p.updated_at DESC LIMIT ? OFFSET ?`
  ).all(...params, limit, offset) as any[]

  // 附带标签
  for (const p of prompts) {
    p.tags = db.prepare(
      'SELECT t.id, t.name, t.color FROM prompt_tags pt JOIN tags t ON pt.tag_id = t.id WHERE pt.prompt_id = ?'
    ).all(p.id)
  }

  return { prompts, pagination: { page, limit, total } }
}

export function createPrompt(db: DB, userId: number, body: any) {
  const title = String(body?.title ?? '').trim()
  const content = String(body?.content ?? '')
  if (!title || !content) fail(400, '标题和内容不能为空')
  if (title.length > 256) fail(400, '标题最长 256 字符')
  const description = String(body?.description ?? '')
  if (description.length > 2000) fail(400, '描述最长 2000 字符')
  if (content.length > 100000) fail(400, '内容最长 100000 字符')

  const folderId = body?.folder_id != null && body.folder_id !== '' ? String(body.folder_id) : null
  if (folderId) {
    const folder = db.prepare('SELECT user_id FROM prompt_folders WHERE id = ?').get(folderId) as { user_id: number } | undefined
    if (!folder) fail(400, '目标提示词文件夹不存在')
    if (folder.user_id !== userId) fail(403, '无权写入此文件夹')
  }

  const tags = Array.isArray(body?.tags) ? body.tags.map(String) : []
  const isAdmin = isUserAdmin(db, userId)
  const loginRequired = isAdmin ? (body?.login_required ? 1 : 0) : 1
  const id = randomUUID()

  if (body?.dry_run === true) {
    return { dry_run: true, changes: { id, title, description, content, folder_id: folderId, tags, login_required: loginRequired } }
  }

  const now = Date.now()
  db.transaction(() => {
    db.prepare(
      `INSERT INTO prompts (id, user_id, title, description, content, folder_id, login_required, version_count, current_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, '1.0.0', ?, ?)`
    ).run(id, userId, title, description, content, folderId, loginRequired, now, now)

    db.prepare(
      `INSERT INTO prompt_versions (id, prompt_id, content, version_number, variables, change_note, created_at)
       VALUES (?, ?, ?, '1.0.0', '', '', ?)`
    ).run(randomUUID(), id, content, now)

    const insTag = db.prepare('INSERT OR IGNORE INTO prompt_tags (prompt_id, tag_id, created_at) VALUES (?, ?, ?)')
    for (const tagId of tags) insTag.run(id, tagId, now)
  })()

  return { prompt: getPromptDetail(db, userId, id) }
}

/** 取提示词详情（含标签），强制归属校验 */
export function getPromptDetail(db: DB, userId: number, id: string) {
  const prompt = db.prepare('SELECT * FROM prompts WHERE id = ? AND user_id = ?').get(id, userId) as any
  if (!prompt) fail(404, '提示词不存在')
  prompt.tags = db.prepare(
    'SELECT t.id, t.name, t.color FROM prompt_tags pt JOIN tags t ON pt.tag_id = t.id WHERE pt.prompt_id = ?'
  ).all(id)
  return prompt
}

export function updatePrompt(db: DB, userId: number, rawId: unknown, body: any) {
  const id = String(rawId)
  const prompt = db.prepare('SELECT * FROM prompts WHERE id = ? AND user_id = ?').get(id, userId) as any
  // AI 只允许操作自己的提示词；管理员的公共提示词不开放 AI 编辑（避免绕过审核流程）
  if (!prompt) fail(404, '提示词不存在')

  // 还原（从回收站恢复）
  if (body?.restore === true || body?.deleted_at === null) {
    if (body?.dry_run === true) return { dry_run: true, target_id: id, changes: { restore: true } }
    db.prepare('UPDATE prompts SET deleted_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?').run(Date.now(), id, userId)
    return { prompt: getPromptDetail(db, userId, id), restored: true }
  }

  const patch: Record<string, any> = {}
  if (body?.title !== undefined) {
    const title = String(body.title).trim()
    if (!title) fail(400, '标题不能为空')
    if (title.length > 256) fail(400, '标题最长 256 字符')
    patch.title = title
  }
  if (body?.description !== undefined) {
    const description = String(body.description)
    if (description.length > 2000) fail(400, '描述最长 2000 字符')
    patch.description = description
  }
  if (body?.content !== undefined) {
    const content = String(body.content)
    if (!content) fail(400, '内容不能为空')
    if (content.length > 100000) fail(400, '内容最长 100000 字符')
    patch.content = content
  }
  if (body?.folder_id !== undefined) {
    const fid = body.folder_id == null || body.folder_id === '' ? null : String(body.folder_id)
    if (fid) {
      const folder = db.prepare('SELECT user_id FROM prompt_folders WHERE id = ?').get(fid) as { user_id: number } | undefined
      if (!folder) fail(400, '目标提示词文件夹不存在')
      if (folder.user_id !== userId) fail(403, '无权写入此文件夹')
    }
    patch.folder_id = fid
  }
  if (body?.is_favorite !== undefined) patch.is_favorite = body.is_favorite ? 1 : 0
  if (body?.login_required !== undefined) patch.login_required = body.login_required ? 1 : 0

  const tags = Array.isArray(body?.tags) ? body.tags.map(String) : undefined
  const contentChanged = patch.content !== undefined && patch.content !== prompt.content

  if (Object.keys(patch).length === 0 && tags === undefined) fail(400, '没有提供任何可更新字段')

  const versionBump = contentChanged
    ? { version_count: (prompt.version_count || 0) + 1, current_version: `${(prompt.version_count || 0) + 1}.0` }
    : {}

  if (body?.dry_run === true) {
    return { dry_run: true, target_id: id, changes: { ...patch, ...versionBump, ...(tags ? { tags } : {}) } }
  }

  const now = Date.now()
  db.transaction(() => {
    const sets = [...Object.keys(patch), ...Object.keys(versionBump)]
    const values = [...Object.values(patch), ...Object.values(versionBump)]
    if (sets.length > 0) {
      db.prepare(`UPDATE prompts SET ${sets.map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ? AND user_id = ?`)
        .run(...values, now, id, userId)
    }
    if (contentChanged) {
      db.prepare(
        `INSERT INTO prompt_versions (id, prompt_id, content, version_number, variables, change_note, created_at)
         VALUES (?, ?, ?, ?, '', ?, ?)`
      ).run(randomUUID(), id, patch.content, versionBump.current_version, String(body?.change_note ?? ''), now)
    }
    if (tags !== undefined) {
      db.prepare('DELETE FROM prompt_tags WHERE prompt_id = ?').run(id)
      const insTag = db.prepare('INSERT OR IGNORE INTO prompt_tags (prompt_id, tag_id, created_at) VALUES (?, ?, ?)')
      for (const tagId of tags) insTag.run(id, tagId, now)
    }
  })()

  return { prompt: getPromptDetail(db, userId, id) }
}

/** 软删除（移入回收站，可恢复）；`permanent: true` 才物理删除 */
export function deletePrompt(db: DB, userId: number, rawId: unknown, body: any) {
  if (body?.confirm !== true) fail(400, '删除操作必须携带 confirm:true')
  const id = String(rawId)
  const prompt = db.prepare('SELECT id, title FROM prompts WHERE id = ? AND user_id = ?').get(id, userId) as any
  if (!prompt) fail(404, '提示词不存在')

  const permanent = body?.permanent === true
  if (body?.dry_run === true) return { dry_run: true, changes: { delete: { id, title: prompt.title }, permanent } }

  if (permanent) {
    db.prepare('DELETE FROM prompts WHERE id = ? AND user_id = ?').run(id, userId)
  } else {
    db.prepare('UPDATE prompts SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(Date.now(), Date.now(), id, userId)
  }
  return { success: true, deleted: { id, title: prompt.title }, permanent, recoverable: !permanent }
}

// ════════════════════════════════════════════════════════════════
// 标签 tags
// ════════════════════════════════════════════════════════════════

export function listTags(db: DB, userId: number) {
  const tags = db.prepare(
    `SELECT t.id, t.name, t.color, t.created_at,
            (SELECT COUNT(*) FROM prompt_tags pt WHERE pt.tag_id = t.id) AS prompt_count
       FROM tags t WHERE t.user_id = ? ORDER BY t.created_at DESC`
  ).all(userId)
  return { tags, count: tags.length }
}

export function createTag(db: DB, userId: number, body: any) {
  const name = String(body?.name ?? '').trim()
  if (!name) fail(400, '标签名称不能为空')
  if (name.length > 64) fail(400, '标签名称最长 64 字符')

  const existing = db.prepare('SELECT * FROM tags WHERE user_id = ? AND name = ?').get(userId, name) as any
  if (existing) return { tag: existing, existed: true }

  if (body?.dry_run === true) return { dry_run: true, changes: { name } }

  const id = randomUUID()
  const now = Date.now()
  const color = body?.color != null ? String(body.color) : ''
  db.prepare('INSERT INTO tags (id, user_id, name, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, userId, name, color, now, now)

  return { tag: db.prepare('SELECT * FROM tags WHERE id = ?').get(id) }
}

/** 删除标签 —— 与 Web 端点语义一致：仅管理员可删除 */
export function deleteTag(db: DB, userId: number, rawId: unknown, body: any) {
  if (body?.confirm !== true) fail(400, '删除操作必须携带 confirm:true')
  if (!isUserAdmin(db, userId)) fail(403, '仅管理员可删除标签')

  const id = String(rawId)
  const tag = db.prepare('SELECT * FROM tags WHERE id = ?').get(id) as any
  if (!tag) fail(404, '标签不存在')

  if (body?.dry_run === true) return { dry_run: true, changes: { delete: { id, name: tag.name } } }

  db.transaction(() => {
    db.prepare('DELETE FROM prompt_tags WHERE tag_id = ?').run(id)
    db.prepare('DELETE FROM tags WHERE id = ?').run(id)
  })()
  return { success: true, deleted: { id, name: tag.name } }
}

// ════════════════════════════════════════════════════════════════
// Token 白嫖通告 token_deals
// ════════════════════════════════════════════════════════════════

/** 列表：公开的 approved 通告 + 自己发布的全部（含 pending / rejected） */
export function listTokenDeals(db: DB, userId: number, query: any) {
  const { limit, page, offset } = paging(query, 50)
  // 公开部分与前台同口径：已删除 / 已失效 / 已过期的 approved 通告不再喂给 AI
  // （否则「前台不显示」的目标会被 AI 通道绕过）。
  // mine=true 时自己发布的条目仍可见（与 Web 端 mine=1 一致），但已删除的不给。
  const where: string[] = [
    // 2026-11-04：改用 state。公开档只认 published（verified 不对外），
    // mine 分支保留「作者能看自己还没上线的」，但已删除的不给。
    `((td.state = 'published' AND (td.expires_at IS NULL OR td.expires_at > ?))`
      + ` OR (td.user_id = ? AND td.state <> 'deleted'))`,
  ]
  const params: any[] = [Date.now(), userId]

  if (query?.mine === 'true' || query?.mine === true) where.push('td.user_id = ?'), params.push(userId)
  if (query?.region) { where.push('td.region = ?'); params.push(String(query.region)) }
  if (query?.quality) { where.push('td.quality = ?'); params.push(String(query.quality)) }
  if (query?.q) {
    const kw = escapeLike(String(query.q).trim())
    where.push(`(td.provider LIKE ? ESCAPE '\\' OR td.title LIKE ? ESCAPE '\\')`)
    params.push(`%${kw}%`, `%${kw}%`)
  }

  const whereSql = where.join(' AND ')
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM token_deals td WHERE ${whereSql}`).get(...params) as { c: number }).c
  // 置顶位（2026-11-16）：与 Web 通道同口径 —— 每个分类只把「已置顶候选」里
  // 热度（vote_up - vote_down）最高的 3 条顶到最前，其余落回普通排序。
  // 原先是 `td.pinned DESC`：所有置顶条目整堆顶在前面（线上曾有 7 条同时置顶）。
  //
  // whereSql 在 SQL 里出现两次（排名 CTE 一次、主查询一次），参数要传两遍，
  // 否则参数错位 → 筛选莫名失效而不是报错。
  const deals = db.prepare(
    `WITH pr AS (${pinnedRankQuery(whereSql, 'td')})
     SELECT td.*, pr.pinned_rank AS pinned_rank FROM token_deals td
     LEFT JOIN pr ON pr.id = td.id WHERE ${whereSql}
      ORDER BY ${pinnedOrderPrefix()}, td.created_at DESC LIMIT ? OFFSET ?`
  ).all(...params, ...params, limit, offset) as any[]

  // 核验派生字段：AI 侧只读（不能自封核验），核验人不外泄
  const now = Date.now()
  for (const d of deals) {
    try { d.models = JSON.parse(d.models || '[]') } catch { d.models = [] }
    // FAQ 与 Web 通道同口径：库里是 JSON 字符串，对外一律给数组（脏数据回 []）
    d.faq = parseFaq(d.faq)
    d.verified_at = Number(d.verified_at || 0)
    d.verify_age_days = verifyAgeDays(d, now)
    d.verify_stale = isVerifyStale(d, now)
    // 与 stripDealPrivateFields 共用同一份字段清单，避免两处各写一遍再漂移
    stripDealPrivateFieldList(d)
  }

  return { token_deals: deals, pagination: { page, limit, total } }
}

/**
 * **只该留在后台、任何对外通道都不下发的通告字段**。
 *
 * 2026-10-30 的教训：脱敏散落在各个端点里「各补一句 delete」，全仓只有两处清了
 * `guest_fingerprint`，而 AI 通道走的是 `SELECT td.*`，于是它一直在下发游客指纹 ——
 * 指纹是「同一游客发过的所有通告」的关联键（与游客评测身份同源算法），泄露即剥掉匿名性。
 *
 * **以后往 `token_deals` 加任何内部字段，都先回到这里加一项**，再去端点里确认没有绕开本函数。
 *
 * ⚠️ 这份清单与 Web 侧的脱敏**必须同口径**，否则会漂移：
 * `server/api/token-deals/[id].get.ts` 与 `index.get.ts` 显式剔除了 6 项
 * （见那里的 `INTERNAL` 注释），而本函数原先只有 3 项 —— `deleted_at` / `invalid_reason`
 * 在 AI 通道会被原样下发。
 *
 * 剔除的理由是**纵深防御**，不是「反正现在读不到」：
 * - `deleted_at`：可见性确实保证已删除的不下发（本函数的 SQL 与 `canReadDeal()` 都挡了）；
 * - `invalid_reason`：**没有这层保证** —— 本函数 `listTokenDeals` 的 WHERE 里
 *   `OR (td.user_id = ? AND td.deleted_at IS NULL)` 让作者仍能读到自己的已失效通告
 *   （与 Web 端 `canReadDeal()` 的作者例外同口径，作者据此续期）。
 *   也就是说作者拉自己的失效通告时，这一列**在库里是有值的**，并非恒为空。
 *
 * 所以「现在恰好为空」不能当论据 —— 一旦过滤条件放宽、或新端点漏了闸门，
 * AI 通道就会比 Web 通道先泄露「谁在何时删的」「为什么判失效」。
 *
 * `reject_reason` **刻意保留**：作者要读到自己被驳回的原因才能改稿重提，
 * 与 Web 端同口径（驳回通告对非作者一律 404，AI 通道同样受 `mine` 约束）。
 */
const DEAL_PRIVATE_FIELDS = [
  'verified_by',       // 核验人用户名（任何身份都不下发）
  'guest_fingerprint', // sha256(ip|ua)，能串联同一游客的全部通告
  'deleted_by',        // 下架操作人
  'deleted_at',        // 谁在何时删的
  'invalid_reason',    // 为什么判失效（expired / votes / manual）
  // 情报来源（2026-11-04）：导入时记下的对标站点详情页地址，属运营留痕。
  // AI 通道走 `SELECT td.*`，不显式剥离就会随列表/详情一起下发。
  'source_url',
  // 分类内置顶排名（2026-11-16）：内部字段，不下发。
  // 它只用于把 `pinned` 换算成「是否真的占住置顶位」。
  'pinned_rank',
] as const

/**
 * 就地剥离内部字段（不动 `models` 反序列化，方便列表循环里单独调用）
 *
 * 顺带把 `pinned` 换算成「**实际占住置顶位**」（2026-11-16）：
 * 库里 pinned=1 只是「进了候选池」，而每个分类只有热度最高的 3 条才占住置顶位。
 * 不换算的话，候选池里第 4~7 名会带着 pinned=1 下发，调用方（AI / 订阅脚本）
 * 会以为它们也被顶在最前 —— 与 Web 通道显示的不一致。
 *
 * ⚠️ 换算必须在删除 `pinned_rank` **之前**做 —— 顺序反了就没有 rank 可用了。
 */
function stripDealPrivateFieldList(row: any): void {
  if (!row || typeof row !== 'object') return
  if ('pinned_rank' in row) {
    row.pinned = occupiesPinnedSlot(row.pinned_rank) ? 1 : 0
  }
  for (const f of DEAL_PRIVATE_FIELDS) {
    if (f in row) delete row[f]
  }
}

/**
 * AI 通道返回的通告行：剥掉只该留在后台的字段。
 *
 * `verified_by`（核验人用户名）属内部审计信息，公开 Web 通道都不下发，AI 通道更不能给；
 * 顺手反序列化 `models`。`verify_stale` / `verify_age_days` 是派生只读字段，不剥离。
 */
function stripDealPrivateFields<T = any>(row: T): T {
  stripDealPrivateFieldList(row)
  const anyRow = row as any
  if (anyRow && typeof anyRow === 'object' && 'models' in anyRow) {
    anyRow.models = parseDealModels(anyRow.models)
  }
  return row
}

export function createTokenDeal(db: DB, userId: number, body: any) {
  const result = validateDealPayload(body)
  if (!result.ok) fail(400, result.error)
  const d = result.data

  const isAdmin = isUserAdmin(db, userId)
  const status = isAdmin ? 'approved' : 'pending'
  const id = newDealId()

  if (body?.dry_run === true) {
    return { dry_run: true, changes: { ...d, status } }
  }

  const now = Date.now()
  db.prepare(`
    INSERT INTO token_deals (
      id, user_id, provider, title, url, call_url, quota, models, region, quality,
      source_tag, category, expires_at, pinned, note, real_name, real_name_other,
      summary, limits, requirements, verify_scope, faq, featured,
      status, state, reject_reason,
      vote_up, vote_down, rating_sum, rating_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, '', 0, 0, 0, 0, ?, ?)
  `).run(
    id, userId, d.provider, d.title, d.url, d.callUrl, d.quota,
    JSON.stringify(d.models), d.region, d.quality, d.sourceTag, d.category,
    d.expiresAt, d.note, d.realName, d.realNameOther,
    d.summary, d.limits, d.requirements, d.verifyScope, JSON.stringify(d.faq),
    status, isAdmin ? 'published' : 'pending', now, now,
  )

  // 管理员直接上线 → 对外「上新」事件
  if (isAdmin) appendDealEvent(db, id, 'online')

  return {
    token_deal: stripDealPrivateFields(db.prepare('SELECT * FROM token_deals WHERE id = ?').get(id)),
    status,
    message: isAdmin ? '已发布（管理员直接上线）' : '已提交，等待管理员审核',
  }
}

/**
 * 通告可被更新的字段 —— **单一真源**在 `./token-deals` 的 `DEAL_PATCHABLE`。
 *
 * 此前本文件与 Web 端点各存一份白名单 + 各写一个 `readDealField`，
 * 属于「同一规则两处实现」的漂移温床：任一侧新增字段，另一侧会静默丢弃。
 * 现统一从共享模块导入。
 *
 * 注意 `featured` 与 `source_url` **不在** `DEAL_PATCHABLE` 里（刻意）：
 *   - `featured` 仅管理员可写 —— 走 Web/AI 的载荷字段会被静默忽略，
 *     管理员改精选请用 Web 表单（那里按 `isAdmin` 单独处理）；
 *   - `source_url` 是运营字段，只由导入脚本直连 DB 写。
 */
const DEAL_UPDATABLE = DEAL_PATCHABLE

/**
 * 更新 Token 白嫖通告 —— **部分更新（patch）语义**：只传要改的字段，未传的保持原值。
 *
 * 这是与 Web 端 `PUT /api/token-deals/:id`（全量替换）的关键差异：
 * AI 通道按字段级 patch 处理，避免「只想改标题却必须回填全部字段」导致的误伤。
 *
 * 权限：通告作者或管理员。
 *   - **已公开（approved）**的他人通告 → **403 + 提案通道引导**（公开通告的存在性本就公开，
 *     404 反而把 AI 客户端逼向「删除重建」，这是线上实际踩到的误伤）；
 *   - **未公开（pending/rejected）**的他人通告 → 404（不泄露私有数据的存在性，与全局隔离策略一致）；
 *   - 修改他人通告的正确路径是提案通道（`submitTokenDealEdit`），不经过本函数。
 * 状态：管理员编辑保持原状态；作者是本人通告的审核人 → 编辑即刻生效，
 *       仅当通告处于 `rejected` 时修正后回到 `pending` 交管理员过目。
 */
export function updateTokenDeal(db: DB, userId: number, rawId: unknown, body: any) {
  const id = String(rawId ?? '').trim()
  if (!id) fail(400, '通告 ID 不能为空')

  const deal = db.prepare('SELECT * FROM token_deals WHERE id = ?').get(id) as any
  if (!deal || deal.deleted_at) fail(404, '通告不存在')

  const isAdmin = isUserAdmin(db, userId)
  if (deal.user_id !== userId && !isAdmin) {
    if (isStatePubliclyVisible(deal.state, deal.expires_at)) {
      fail(403, '通告由他人创建，不能直接编辑。修改请提交建议：POST /api/ai/token-deals/' + id + '/edits'
        + '（只传要改的字段，可带 comment 说明理由；需经通告作者或管理员审核后才生效）')
    }
    fail(404, '通告不存在')
  }

  const fields = new Map<string, any>()
  for (const key of DEAL_UPDATABLE) {
    const { present, value } = readDealField(body, key)
    if (present) fields.set(key, value)
  }
  if (fields.size === 0) fail(400, '没有提供任何可更新字段')

  // 与新建共用同一套校验：以原值为底、用请求体覆盖后整体校验，
  // 避免「更新路径」与「创建路径」的字段规则各自漂移。
  const currentModels = parseDealModels(deal.models)
  const merged: any = {
    provider: deal.provider,
    title: deal.title,
    url: deal.url,
    call_url: deal.call_url,
    quota: deal.quota,
    models: currentModels,
    region: deal.region,
    quality: deal.quality,
    source_tag: deal.source_tag,
    // 既有缺陷修复（2026-10-30，非本批引入）：`category` 原先既不在 merged 底稿、也不在
    // compare 与 UPDATE 段，于是 AI 通道 PUT 一个 category 会「校验通过 → changes 里没有 →
    // 库里没变 → 接口回『已保存』」，属对调用方撒谎。三处一并补齐。
    category: deal.category,
    expires_at: deal.expires_at,
    note: deal.note,
    // 是否实名（2026-10-30）：以库中现值为底，未传则保持 —— 与其余字段同规。
    // 校验（枚举 + real_name_other 清空规则）仍由 validateDealPayload 单点负责。
    real_name: deal.real_name ?? '',
    real_name_other: deal.real_name_other ?? '',
    // 结构化字段（2026-11-04）：同样「以库中现值为底」。`faq` 必须解成数组再进 merged ——
    // 库里是 JSON 字符串，而 `validateDealPayload` 的 `normalizeFaq` 两种形态都收，
    // 但 compare 段要靠数组形态才能与请求体的数组正确比对。
    summary: deal.summary ?? '',
    limits: deal.limits ?? '',
    requirements: deal.requirements ?? '',
    verify_scope: deal.verify_scope ?? '',
    faq: parseFaq(deal.faq),
  }
  for (const [k, v] of fields) merged[k] = v

  const result = validateDealPayload(merged)
  if (!result.ok) fail(400, result.error)
  const d = result.data

  const status = isAdmin ? deal.status : (deal.status === 'rejected' ? 'pending' : deal.status)

  const compare: Array<[string, any, any]> = [
    ['provider', d.provider, deal.provider],
    ['title', d.title, deal.title],
    ['url', d.url, deal.url],
    ['call_url', d.callUrl, deal.call_url],
    ['quota', d.quota, deal.quota],
    ['models', d.models, currentModels],
    ['region', d.region, deal.region],
    ['quality', d.quality, deal.quality],
    ['source_tag', d.sourceTag, deal.source_tag],
    ['category', d.category, deal.category],
    ['expires_at', d.expiresAt, deal.expires_at],
    ['note', d.note, deal.note],
    // 是否实名：同样进 changes，dry_run 能预演、正式执行能如实报告
    ['real_name', d.realName, deal.real_name ?? ''],
    ['real_name_other', d.realNameOther, deal.real_name_other ?? ''],
    // 结构化字段（2026-11-04）：逐字沿用上面那条教训 —— 凡在 DEAL_PATCHABLE 里的字段，
    // 都必须同时出现在 merged / compare / UPDATE 三处，否则「校验通过但没写库」。
    ['summary', d.summary, deal.summary ?? ''],
    ['limits', d.limits, deal.limits ?? ''],
    ['requirements', d.requirements, deal.requirements ?? ''],
    ['verify_scope', d.verifyScope, deal.verify_scope ?? ''],
    ['faq', d.faq, parseFaq(deal.faq)],
  ]
  const changes: Record<string, any> = {}
  for (const [k, next, prev] of compare) {
    if (JSON.stringify(next) !== JSON.stringify(prev)) changes[k] = { from: prev, to: next }
  }
  if (status !== deal.status) changes.status = { from: deal.status, to: status }

  if (body?.dry_run === true) {
    return { dry_run: true, target_id: id, changes }
  }

  db.prepare(`
    UPDATE token_deals SET
      provider = ?, title = ?, url = ?, call_url = ?, quota = ?, models = ?,
      region = ?, quality = ?, source_tag = ?, category = ?, expires_at = ?, note = ?,
      real_name = ?, real_name_other = ?,
      summary = ?, limits = ?, requirements = ?, verify_scope = ?, faq = ?,
      status = ?, state = ?, reject_reason = '', updated_at = ?
    WHERE id = ?
  `).run(
    d.provider, d.title, d.url, d.callUrl, d.quota, JSON.stringify(d.models),
    d.region, d.quality, d.sourceTag, d.category, d.expiresAt, d.note,
    d.realName, d.realNameOther,
    d.summary, d.limits, d.requirements, d.verifyScope, JSON.stringify(d.faq),
    // state 跟随 status（与 Web PUT 同一规则：被驳回后重编辑 → 回到待审）
    status, status === 'approved' ? deal.state : (deal.status === 'rejected' ? 'pending' : deal.state),
    Date.now(), id,
  )

  // 「变更 / 续期」事件：只发公开可见通告的实质变化（status 流转由审核链路自己发 online）
  const diffList = Object.entries(changes)
    .filter(([k]) => k !== 'status')
    .map(([k, v]: [string, any]) => ({ field: k, label: DEAL_FIELD_LABELS[k] || k, from: v.from, to: v.to }))
  if (diffList.length) {
    const onlyExpiry = diffList.every(item => item.field === 'expires_at')
    appendDealEvent(db, id, onlyExpiry ? 'renewed' : 'updated', { before: deal, changes: diffList })
  }

  const updated = stripDealPrivateFields(db.prepare('SELECT * FROM token_deals WHERE id = ?').get(id))

  return {
    token_deal: updated,
    status,
    changes,
    message: status === 'pending' && deal.status === 'rejected'
      ? '已保存，等待管理员重新审核'
      : '已保存',
  }
}

export function deleteTokenDeal(db: DB, userId: number, rawId: unknown, body: any) {
  if (body?.confirm !== true) fail(400, '删除操作必须携带 confirm:true')
  const id = String(rawId)
  const deal = db.prepare('SELECT id, user_id, title, deleted_at FROM token_deals WHERE id = ?').get(id) as any
  if (!deal || deal.deleted_at) fail(404, '通告不存在')
  if (deal.user_id !== userId && !isUserAdmin(db, userId)) fail(403, '无权删除此通告')

  if (body?.dry_run === true) {
    return { dry_run: true, changes: { delete: { id, title: deal.title } } }
  }

  // 软删除（与 Web 端点同语义）：明细保留、可恢复；物理删除只走后台 purge 端点
  if (!softDeleteDeal(db, id, userId)) fail(409, '通告已被删除')

  return { success: true, deleted: { id, title: deal.title } }
}

// ─── 修改建议（提案）────────────────────────────────────────────
//
// 站点规则：**通告内容允许所有人修改，但需经「通告作者」或「管理员」审核。**
// 管理员可处理所有用户的提案。以下函数是 Web 端点的同一实现，只做错误映射。

/** 把服务层 `EditOpResult` 映射为 AI 通道的 `fail()` */
function unwrapEditOp<T>(result: { ok: true; data: T } | { ok: false; status: number; error: string }): T {
  if (!result.ok) fail(result.status, result.error)
  return result.data
}

/**
 * 对任意通告提交**字段级**修改建议（只传要改的字段）。
 *
 * 任何登录用户都可提交；同一人对同一通告只保留一条待审提案，再次提交即覆盖。
 * 通过前主表内容不受影响。**dry_run 只预演校验与字段差异，不落库。**
 */
export function submitTokenDealEdit(db: DB, userId: number, rawDealId: unknown, body: any) {
  const viewer = { id: userId, isAdmin: isUserAdmin(db, userId) }

  if (body?.dry_run === true) {
    // 预演必须是**纯只读** —— 不调用 submitDealEdit（它会写库），
    // 改为就地复算一遍校验与 diff，保证 dry_run 不产生任何副作用。
    const dealId = String(rawDealId ?? '').trim()
    if (!dealId) fail(400, '通告 ID 不能为空')

    const deal = db.prepare('SELECT * FROM token_deals WHERE id = ?').get(dealId) as any
    if (!deal || deal.deleted_at) fail(404, '通告不存在')

    const isReviewer = viewer.isAdmin || deal.user_id === userId
    if (!isStatePubliclyVisible(deal.state, deal.expires_at) && !isReviewer) fail(404, '通告不存在')

    const patch = extractDealPatch(body)
    if (Object.keys(patch).length === 0) fail(400, '没有提供任何可修改字段')

    const validated = validateDealPatch(deal, patch)
    if (!validated.ok) fail(400, validated.error)

    const diff = diffDealPatch(deal, patch)
    if (diff.length === 0) fail(400, '修改内容与当前一致，无需提交')

    return {
      dry_run: true,
      target_id: dealId,
      changes: diff,
      note: '预演仅返回将提交的字段差异，未写入任何内容；正式提交后需经通告作者或管理员审核才会生效。',
    }
  }

  return unwrapEditOp(submitDealEdit(db, viewer, rawDealId, body))
}

/** 列出某通告的修改建议：作者/管理员见全部，其他人仅见自己提交的 */
export function listTokenDealEditList(db: DB, userId: number, rawDealId: unknown, query: any) {
  const viewer = { id: userId, isAdmin: isUserAdmin(db, userId) }
  return unwrapEditOp(listDealEdits(db, viewer, rawDealId, query))
}

/**
 * 「待我审核」的修改建议。
 *
 * 管理员 → 全部用户的待审提案；普通用户 → 自己发布的通告上、他人提交的待审提案。
 */
export function listReviewableTokenDealEdits(db: DB, userId: number, query: any) {
  const viewer = { id: userId, isAdmin: isUserAdmin(db, userId) }
  return unwrapEditOp(listReviewableEdits(db, viewer, query))
}

/**
 * 审核修改建议 —— 权限为**通告作者或管理员**，他人一律 404。
 *
 * `action: 'approve'` 会把提案 patch 合并进通告（以当前库中内容为底）；
 * `action: 'reject'` 需带 `reason`。
 * **dry_run 只复述将要发生的事，不改动提案与通告。**
 */
export function reviewTokenDealEdit(db: DB, userId: number, rawEditId: unknown, body: any) {
  const viewer = { id: userId, isAdmin: isUserAdmin(db, userId) }
  const editId = String(rawEditId ?? '').trim()
  if (!editId) fail(400, '建议 ID 不能为空')

  if (body?.dry_run === true) {
    // 纯只读预演：校验权限与可审状态，返回将执行的动作，不写库
    const registry = db.prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'token_deal_edits'"
    ).get()
    if (!registry) fail(500, '服务器尚未完成数据库迁移，请稍后重试')

    const edit = db.prepare(
      'SELECT e.*, d.user_id AS deal_user_id FROM token_deal_edits e JOIN token_deals d ON d.id = e.deal_id WHERE e.id = ?'
    ).get(editId) as any
    if (!edit) fail(404, '建议不存在')
    if (edit.deal_user_id !== userId && !viewer.isAdmin) fail(404, '建议不存在')
    if (edit.status !== 'pending') fail(409, `该建议已${edit.status === 'approved' ? '通过' : '驳回'}，无需重复审核`)

    const action = String(body?.action ?? '')
    if (action !== 'approve' && action !== 'reject') fail(400, '审核动作必须是 approve 或 reject')

    const deal = db.prepare('SELECT * FROM token_deals WHERE id = ?').get(edit.deal_id) as any
    return {
      dry_run: true,
      edit_id: editId,
      deal_id: edit.deal_id,
      action,
      changes: action === 'approve' ? diffDealPatch(deal, parseEditPayload(edit.payload)) : [],
      note: action === 'approve'
        ? '预演：通过后上述差异将写入通告，未写入任何内容。'
        : '预演：驳回后该建议将标记为已驳回，未写入任何内容。',
    }
  }

  return unwrapEditOp(reviewDealEdit(db, viewer, rawEditId, body))
}

/** 安全解析提案 payload（ai-service 内部用） */
function parseEditPayload(raw: unknown): Record<string, any> {
  try {
    const parsed = JSON.parse(String(raw ?? '{}'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/** 撤回自己提交的修改建议（仅待审状态可撤回） */
export function withdrawTokenDealEdit(db: DB, userId: number, rawEditId: unknown) {
  const viewer = { id: userId, isAdmin: isUserAdmin(db, userId) }
  return unwrapEditOp(withdrawDealEdit(db, viewer, rawEditId))
}

// ════════════════════════════════════════════════════════════════
// 福利 Key（token_keys）— PAT 写通道（docs/08 §4.3 F4）
//
// 数据链路：爬虫每轮把最新快照经 POST /api/ai/token-keys 上报，本模块是
// 该通道的唯一写库实现（upsert 按 UNIQUE(key_hash, base_url)）。
//
// 红线（07 §8.5 / docs/08 §1.3）：本模块任何返回、错误信息、日志都不得出现
// 明文 key、key_hash 值或 key_encrypted 密文 —— 校验失败只报字段名不回显值，
// 返回行恒走 TOKEN_KEY_PUBLIC_FIELDS 白名单（key_encrypted / key_hash 根本不在列）。
// ════════════════════════════════════════════════════════════════

/** 字段长度上限（docs/08 §4.3，照 ./token-deals LIMITS 风格；models 复用 normalizeModels 的 20 条上限） */
export const KEY_LIMITS = {
  keyMasked: 260,
  sourceUrl: 500,
  sourceTitle: 200,
  sourceAuthor: 60,
  provider: 60,
  note: 500,
  models: 20,
} as const

/** source 枚举（07 §8.4 / crawler interfaces.py:60-72）+ manual（2026-12-21 管理端手动添加） */
const KEY_SOURCES = ['post', 'aggregator_leak', 'reply_visible_guide', 'manual'] as const

/** confidence 枚举（(key, base_url) 配对置信度，07 §8.2） */
const KEY_CONFIDENCES = ['high', 'medium', 'low'] as const

/** verdict 枚举（9 值，07 §8.4 / crawler interfaces.py:49-61；tls_invalid 2026-10-09 新增） */
const KEY_VERDICTS = [
  'valid', 'quota', 'limited', 'dead',
  'unknown', 'restricted', 'blocked_by_waf', 'endpoint_unsupported', 'tls_invalid',
] as const

/**
 * 明文 key 形状正则 —— tokenhub local_server.py:47-52 的 JS 等价式（07 §8.2
 * 分层厂商前缀 + 通用 sk- 兜底）。脱敏值中的 `*` 会截断 `{10,220}` 尾段、
 * 天然不命中，故「含 * 的脱敏形态」可原样通过本闸门（同 local_server 实测行为）。
 */
// 前缀池来自真源 `utils/key-redact.ts`，与读侧脱敏**共用同一份清单**。
// 原先这里手写 11 个前缀，而读侧只有 9 个（少了 AIza / ghp_）——
// 后果是 Google API Key 与 GitHub Token 能过这道闸门，却不会被读侧脱敏，明文下发。
// 尾段长度 {10,220} 与后顾断言保持原样（闸门语义：整段必须都像密钥）。
const PLAIN_KEY_SOURCE =
  '(?<![A-Za-z0-9_\\-])(?:' +
  KEY_PREFIX_ALTERNATION +
  ')[A-Za-z0-9_\\-]{10,220}'

/**
 * 读侧字段白名单 —— 15 字段（docs/08 §4.2 + 2026-10-08 设计变更）。key_encrypted /
 * key_hash / error_message_raw 红线列与 note / consecutive_failures 内部诊断列不在其列。
 * 设计变更（2026-10-08 二次调整）：`key_plain` 明文**不进任何列表/详情响应**——
 * 完整 key 只经 GET /api/token-keys/:id/copy 按需下发（页面不明文渲染，SSR
 * payload 也不含）；`post_time` 为原帖发帖时间原文字符串。
 */
const TOKEN_KEY_PUBLIC_FIELDS = [
  'id', 'key_masked', 'verdict', 'confidence', 'provider', 'base_url', 'models', 'source',
  'source_id', 'source_tid', 'source_url', 'source_title', 'first_seen_at', 'last_probe_at', 'post_time',
].join(', ')

/** 归一化后的上行载荷（列名用 snake_case，与请求体 / 表列一致） */
export interface TokenKeyPayload {
  key_hash: string
  base_url: string
  key_masked: string
  key_encrypted: string | null
  key_plain: string
  provider: string
  models: string[]
  source: string
  confidence: string
  verdict: string
  source_id: string
  source_tid: number | null
  source_url: string
  source_title: string
  source_author: string
  consecutive_failures: number
  last_probe_at: number | null
  first_seen_at: number | null
  post_time: string
  note: string
}

export type TokenKeyValidateResult =
  | { ok: true; data: TokenKeyPayload }
  | { ok: false; error: string }

function str(v: unknown): string {
  return String(v ?? '').trim()
}

/** 「正整数或缺省」语义：缺省 / null / '' → null；其余必须为正整数 */
function posIntOrNull(v: unknown): number | null | undefined {
  if (v === undefined || v === null || v === '') return null
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) return undefined // undefined = 非法
  return n
}

/** 「非负整数或缺省」语义：缺省 / null / '' → null；其余必须为非负整数 */
function nonNegIntOrNull(v: unknown): number | null | undefined {
  if (v === undefined || v === null || v === '') return null
  const n = Number(v)
  if (!Number.isInteger(n) || n < 0) return undefined // undefined = 非法
  return n
}

/**
 * 校验并归一化「福利 Key」上行载荷（docs/08 §4.3）。
 * 只做字段级校验与 C 类强制覆盖，权限映射（PAT→pending / 管理员→published）
 * 与落库由 upsertTokenKey 负责 —— 分工同 validateDealPayload。
 */
export function validateTokenKeyPayload(body: any): TokenKeyValidateResult {
  // key_hash 必填且 64 位小写 sha256 hex（去重身份的一半；错误信息不回显值）
  const keyHash = str(body?.key_hash).toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(keyHash)) {
    return { ok: false, error: 'key_hash 必填且必须为 64 位小写 sha256 hex' }
  }

  const source = str(body?.source) || 'post'
  if (!(KEY_SOURCES as readonly string[]).includes(source)) {
    return { ok: false, error: 'source 取值非法（post / aggregator_leak / reply_visible_guide）' }
  }

  const confidence = str(body?.confidence) || 'low'
  if (!(KEY_CONFIDENCES as readonly string[]).includes(confidence)) {
    return { ok: false, error: 'confidence 取值非法（high / medium / low）' }
  }

  const verdict = str(body?.verdict) || 'unknown'
  if (!(KEY_VERDICTS as readonly string[]).includes(verdict)) {
    return { ok: false, error: 'verdict 取值非法（8 值白名单）' }
  }

  const provider = str(body?.provider)
  if (provider.length > KEY_LIMITS.provider) return { ok: false, error: `provider 不能超过 ${KEY_LIMITS.provider} 字` }

  const keyMasked = str(body?.key_masked)
  if (keyMasked.length > KEY_LIMITS.keyMasked) return { ok: false, error: `key_masked 长度不能超过 ${KEY_LIMITS.keyMasked}` }

  const sourceUrl = str(body?.source_url)
  if (sourceUrl.length > KEY_LIMITS.sourceUrl) return { ok: false, error: `source_url 不能超过 ${KEY_LIMITS.sourceUrl} 字` }

  const sourceTitle = str(body?.source_title)
  if (sourceTitle.length > KEY_LIMITS.sourceTitle) return { ok: false, error: `source_title 不能超过 ${KEY_LIMITS.sourceTitle} 字` }

  const sourceAuthor = str(body?.source_author)
  if (sourceAuthor.length > KEY_LIMITS.sourceAuthor) return { ok: false, error: `source_author 不能超过 ${KEY_LIMITS.sourceAuthor} 字` }

  const note = str(body?.note)
  if (note.length > KEY_LIMITS.note) return { ok: false, error: `note 不能超过 ${KEY_LIMITS.note} 字` }

  // 2026-10-08 设计变更：key_plain 明文公开（页面可复制），但仍限长防滥用；
  // post_time 为原帖时间原文字符串（格式由采集端保证，站点不解析只透传展示）。
  const keyPlain = str(body?.key_plain)
  if (keyPlain.length > 200) return { ok: false, error: 'key_plain 不能超过 200 字' }

  const postTime = str(body?.post_time)
  if (postTime.length > 64) return { ok: false, error: 'post_time 不能超过 64 字' }

  const sourceTid = nonNegIntOrNull(body?.source_tid)
  if (sourceTid === undefined) return { ok: false, error: 'source_tid 必须是非负整数或缺省' }

  const consecutiveFailuresRaw = nonNegIntOrNull(body?.consecutive_failures)
  if (consecutiveFailuresRaw === undefined) return { ok: false, error: 'consecutive_failures 必须是非负整数或缺省' }

  const lastProbeAt = posIntOrNull(body?.last_probe_at)
  if (lastProbeAt === undefined) return { ok: false, error: 'last_probe_at 必须是正整数（秒级）或缺省' }

  const firstSeenAt = posIntOrNull(body?.first_seen_at)
  if (firstSeenAt === undefined) return { ok: false, error: 'first_seen_at 必须是正整数（秒级）或缺省' }

  // B 类硬闸门（docs/08 §4.3）：非 C 类且 key_masked 非空时，必须是「含 * 的脱敏
  // 形态」且不得命中明文形状正则 —— F3 白名单把 key_masked 原样透传上公开页，
  // 服务端不拦明文形状，明文 key 就能经 F4 入库、经 F3 上页。
  const keyEncrypted = body?.key_encrypted === undefined || body?.key_encrypted === null
    ? null
    : str(body?.key_encrypted)
  if (source !== 'reply_visible_guide' && keyMasked) {
    if (!keyMasked.includes('*') || new RegExp(PLAIN_KEY_SOURCE).test(keyMasked)) {
      return { ok: false, error: 'key_masked 必须是脱敏形态（含 *），不得提交明文' }
    }
  }

  const data: TokenKeyPayload = {
    key_hash: keyHash,
    base_url: str(body?.base_url),
    key_masked: keyMasked,
    key_encrypted: keyEncrypted,
    key_plain: keyPlain,
    provider,
    models: normalizeModels(body?.models),
    source,
    confidence,
    verdict,
    source_id: str(body?.source_id) || 'linux_sb',
    source_tid: sourceTid,
    source_url: redactKeyLike(sourceUrl),
    // source_title / source_url **就地清洗密钥形态串**（2026-11-05 新增）：
    // 这两个字段是「原帖标题 / 原帖地址」，语义上绝不该含 key，但实测确实漏进来过
    // （一把 51 字符明文 key 混在 source_title 里，随列表响应与页面 HTML 外流）。
    // 选择**清洗而非拒收**：为了一个元数据字段的脏值而整条丢弃，会连带丢掉真实可用的 key。
    // 注意 `base_url` 不能这样处理 —— 部分站点「URL 即 key」，base_url 合法含 key，
    // 只能靠出口侧遮蔽（见 token-keys/index.get.ts 与 utils/key-redact.ts）。
    source_title: redactKeyLike(sourceTitle),
    source_author: sourceAuthor,
    consecutive_failures: consecutiveFailuresRaw ?? 0,
    last_probe_at: lastProbeAt,
    first_seen_at: firstSeenAt,
    post_time: postTime,
    note,
  }

  // C 类服务端强制覆盖（D2 红线，不信任客户端）：指引行零 key 数据 ——
  // 即使 payload 带了值也丢弃。post_time 是原帖时间（非 key 数据）保留。
  if (source === 'reply_visible_guide') {
    data.key_masked = ''
    data.key_encrypted = null
    data.key_plain = ''
    data.base_url = ''
  }

  return { ok: true, data }
}

/**
 * 按 `UNIQUE(key_hash, base_url)` upsert 福利 Key（docs/08 §4.3，
 * 照 crawler/store/db.py:354-420 upsert_token_key 的列所有权纪律重写为 TS）。
 *
 * 审核映射（07 F4 / D9）：管理员 PAT 直上 published，普通 PAT 入 pending ——
 * **只在 INSERT 时判定**；UPDATE 绝不动 deal_status（不复活 hidden、
 * 不把 pending 刷成 published，db.py:365-372 注释原文同义）。
 * UPDATE 列所有权：只刷可变列（key_masked / key_encrypted=COALESCE / provider /
 * models / source / confidence / verdict / consecutive_failures / last_probe_at /
 * note / updated_at）；id / key_hash / base_url / source_* / first_seen_at /
 * created_at 是身份历史。verdict 允许更新：PAT 通道里爬虫是唯一写者
 * （07 C3「存量 key 每轮 upsert 最新 verdict」——与爬虫本地库由状态机独占写不同）。
 *
 * 时间戳纪律：token_keys 沿爬虫语义存**秒**（与站点其余表的毫秒不同，
 * 页面渲染 ×1000，两库直拷才不需要换算）。
 *
 * 返回：`{ token_key: {…白名单 14 字段, deal_status}, upserted, status, message }`；
 * `dry_run: true` 时只返回归一化结果不落库（爬虫切 PAT 的首轮预演，07 §6.2 C1）。
 */
export function upsertTokenKey(db: DB, userId: number, body: any) {
  const result = validateTokenKeyPayload(body)
  if (!result.ok) fail(400, result.error)
  const d = result.data

  const isAdmin = isUserAdmin(db, userId)
  const dealStatus = isAdmin ? 'published' : 'pending'

  // dry_run：返回归一化后的行（白名单口径，不含 key_hash / key_encrypted / 内部诊断列）
  if (body?.dry_run === true) {
    return {
      dry_run: true,
      changes: {
        key_masked: d.key_masked,
        key_plain: d.key_plain ? `${d.key_plain.slice(0, 6)}***` : '',
        base_url: d.base_url,
        provider: d.provider,
        models: d.models,
        source: d.source,
        confidence: d.confidence,
        verdict: d.verdict,
        source_id: d.source_id,
        source_tid: d.source_tid,
        source_url: d.source_url,
        source_title: d.source_title,
        first_seen_at: d.first_seen_at,
        last_probe_at: d.last_probe_at,
        post_time: d.post_time,
        deal_status: dealStatus,
      },
    }
  }

  const newId = randomUUID().replace(/-/g, '')
  const nowSec = Math.floor(Date.now() / 1000)

  let rowId = newId
  let upserted: 'inserted' | 'updated' = 'inserted'

  // 查存量 + 插入/更新整体包事务（CLAUDE.md:103 多步写纪律，本文件既有 6 处先例）
  db.transaction(() => {
    const existing = db.prepare('SELECT id FROM token_keys WHERE key_hash = ? AND base_url = ?')
      .get(d.key_hash, d.base_url) as { id: string } | undefined

    if (existing) {
      upserted = 'updated'
      rowId = existing.id
      db.prepare(`
        UPDATE token_keys SET
          key_masked = ?,
          key_encrypted = COALESCE(?, key_encrypted),
          key_plain = COALESCE(NULLIF(?, ''), key_plain),
          provider = ?,
          models = ?,
          source = ?,
          confidence = ?,
          verdict = ?,
          consecutive_failures = ?,
          last_probe_at = ?,
          post_time = ?,
          note = ?,
          updated_at = ?
        WHERE id = ?
      `).run(
        d.key_masked,
        d.key_encrypted, // null → 保留既有密文（不清空）
        d.key_plain, // 空串 → 保留既有明文（guide 行 / 解密失败行不清空站点已存的值）
        d.provider,
        JSON.stringify(d.models),
        d.source,
        d.confidence,
        d.verdict,
        d.consecutive_failures,
        d.last_probe_at,
        d.post_time,
        d.note,
        nowSec,
        rowId,
      )
    } else {
      db.prepare(`
        INSERT INTO token_keys (
          id, source_id, source_tid, source_url, source_title, source_author,
          key_masked, key_hash, key_encrypted, key_plain, base_url, provider, models,
          source, confidence, verdict, consecutive_failures, last_probe_at,
          first_seen_at, post_time, deal_status, note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        newId,
        d.source_id,
        d.source_tid,
        d.source_url,
        d.source_title,
        d.source_author,
        d.key_masked,
        d.key_hash,
        d.key_encrypted,
        d.key_plain,
        d.base_url,
        d.provider,
        JSON.stringify(d.models),
        d.source,
        d.confidence,
        d.verdict,
        d.consecutive_failures,
        d.last_probe_at,
        d.first_seen_at,
        d.post_time,
        dealStatus,
        d.note,
        nowSec,
        nowSec,
      )
    }
  })()

  const row = db
    .prepare(`SELECT ${TOKEN_KEY_PUBLIC_FIELDS}, deal_status FROM token_keys WHERE id = ?`)
    .get(rowId) as any

  return {
    // 出口侧同样遮蔽密钥形态串（与写入侧清洗构成纵深防御；base_url 也一并遮蔽）：
    // 写入侧清洗只覆盖**本次**上报，存量的脏行仍要靠这里兜住。
    token_key: {
      ...row,
      models: parseDealModels(row?.models),
      base_url: redactKeyLike(row?.base_url),
      source_title: redactKeyLike(row?.source_title),
      source_url: redactKeyLike(row?.source_url),
    },
    upserted,
    status: dealStatus,
    message: upserted === 'inserted'
      ? (isAdmin ? '已入库并发布（管理员 PAT 直上）' : '已入库，待管理员审核转正')
      : '已更新现有行（key_hash + base_url 命中）',
  }
}

/** prune 请求体里的一个身份对（与 UNIQUE(key_hash, base_url) 同构） */
export interface TokenKeyIdentity {
  key_hash: string
  base_url: string
}

/**
 * 对账清理 token_keys（2026-10-08 站点方需求「失效 key 及时清理」）。
 *
 * 语义：删除 ``published`` 且 (key_hash, base_url) **不在** keep 列表中的行 ——
 * 爬虫每轮全量快照上报后调用，dead / 下架 / 过期 guide 行因此自动从站点消失，
 * 而爬虫本地库照旧保留（状态机历史）。hidden 与 pending 行永不删（管理员审核
 * 数据不归爬虫管）。身份命中按精确匹配；keep 为空表示清空全部 published。
 *
 * 权限：仅管理员 PAT（端点层已判 delete scope + isUserAdmin，此处再判一次防御纵深）。
 * 返回 { deleted }；审计由 defineAiHandler 统一记录（不含请求体）。
 *
 * 2026-12-21：`source='manual'`（管理端「手动添加 Key」）不归爬虫管，对账清理永不删它们。
 * 否则爬虫每轮的 keep 列表里没有手动录入的 Key，下一轮 prune 会把它们全部清掉。
 */
export function pruneTokenKeys(db: DB, userId: number, keep: TokenKeyIdentity[]) {
  if (!isUserAdmin(db, userId)) {
    fail(403, '对账清理仅管理员 PAT 可用')
  }

  const known = new Set(
    keep
      .filter(k => k && typeof k.key_hash === 'string' && k.key_hash)
      .map(k => `${String(k.key_hash).toLowerCase()}\u0000${String(k.base_url ?? '')}`),
  )
  if (known.size > 2000) {
    fail(400, 'keep 列表过大（上限 2000）')
  }

  let deleted = 0
  db.transaction(() => {
    const rows = db.prepare(
      "SELECT id, key_hash, base_url FROM token_keys WHERE deal_status = 'published' AND source != 'manual'",
    ).all() as Array<{ id: string, key_hash: string, base_url: string }>
    const stale = rows.filter(r => !known.has(`${r.key_hash}\u0000${r.base_url ?? ''}`))
    for (const r of stale) {
      db.prepare('DELETE FROM token_keys WHERE id = ?').run(r.id)
    }
    deleted = stale.length
    // 级联清理可用性投票（token_key_votes 无外键，不会自动级联；对照 deal 删除时
    // 清理游客投票的先例）。best-effort：旧库表未迁移时不阻断对账清理。
    deleteKeyVotesForKeys(db, stale.map(r => r.id))
  })()

  return { deleted, keep_count: known.size }
}
