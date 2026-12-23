import { describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import {
  buildFallbackReply,
  loadPublicDocs,
  normalizeAssistantBaseUrl,
  type AssistantDoc,
} from '../server/utils/assistant-rag'

function createTestDb() {
  const db = new Database(':memory:')
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, is_admin INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE folders (id INTEGER PRIMARY KEY, name TEXT DEFAULT '', parent_id INTEGER, login_required INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE bookmarks (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL,
      description TEXT DEFAULT '', folder_id INTEGER, login_required INTEGER DEFAULT 0, label TEXT NOT NULL DEFAULT 'web'
    );
    CREATE TABLE prompt_folders (id TEXT PRIMARY KEY, name TEXT DEFAULT '', user_id INTEGER DEFAULT 1, parent_id TEXT, login_required INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE prompts (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL, description TEXT DEFAULT '',
      content TEXT NOT NULL DEFAULT '', folder_id TEXT, login_required INTEGER DEFAULT 0, deleted_at INTEGER
    );
    CREATE TABLE token_deals (
      id TEXT PRIMARY KEY, provider TEXT NOT NULL, title TEXT NOT NULL, quota TEXT DEFAULT '',
      models TEXT DEFAULT '[]', quality TEXT DEFAULT '中品', category TEXT DEFAULT 'token',
      expires_at INTEGER, note TEXT DEFAULT '', state TEXT NOT NULL DEFAULT 'published'
    );
    CREATE TABLE token_keys (
      id TEXT PRIMARY KEY, provider TEXT, models TEXT, verdict TEXT, vote_up INTEGER DEFAULT 0,
      vote_down INTEGER DEFAULT 0, deal_status TEXT NOT NULL, source TEXT DEFAULT 'official', first_seen_at INTEGER
    );
  `)

  db.prepare('INSERT INTO users (id, is_admin) VALUES (1, 1), (2, 0)').run()

  // 文件夹：10 公开根目录，11 锁定根目录，12 继承锁定子目录
  db.prepare('INSERT INTO folders (id, parent_id, login_required) VALUES (10, NULL, 0), (11, NULL, 1), (12, 11, 0)').run()
  db.prepare(`
    INSERT INTO bookmarks (id, user_id, title, url, folder_id, login_required, label) VALUES
      (1, 1, '公开AI工具', 'https://public-tool.example.com', 10, 0, 'web'),
      (2, 1, '私藏银行后台', 'https://secret-internal.example.com', 11, 0, 'web'),
      (3, 1, '继承锁定目录里的站点', 'https://inherited-secret.example.com', 12, 0, 'web'),
      (4, 1, '自己标私密的公开目录书签', 'https://row-locked.example.com', 10, 1, 'web'),
      (5, 1, '精选集池条目', 'https://pool-only.example.com', 10, 0, ''),
      (6, 2, '普通用户的私人书签', 'https://user2-private.example.com', 10, 0, 'web')
  `).run()

  db.prepare(`
    INSERT INTO prompt_folders (id, parent_id, login_required) VALUES ('pf-open', NULL, 0), ('pf-lock', NULL, 1)
  `).run()
  db.prepare(`
    INSERT INTO prompts (id, user_id, title, description, content, folder_id, login_required, deleted_at) VALUES
      ('p-open', 1, '公众号排版提示词', '写公众号用', '你是一名公众号编辑……', 'pf-open', 0, NULL),
      ('p-private', 1, '内部机密提示词', '机密', '内部密钥机密内容', 'pf-open', 1, NULL),
      ('p-deleted', 1, '回收站里的提示词', '已删除', '回收站内容', 'pf-open', 0, 1700000000000),
      ('p-folder-lock', 1, '锁定文件夹提示词', '锁定', '锁定文件夹内容', 'pf-lock', 0, NULL),
      ('p-user2', 2, '普通用户提示词', '个人', '用户2个人提示词内容', 'pf-open', 0, NULL)
  `).run()

  const future = Date.now() + 86400_000
  const past = Date.now() - 86400_000
  db.prepare(`
    INSERT INTO token_deals (id, provider, title, quota, state, expires_at) VALUES
      ('deal-live', '硅基流动', '实名送16元', '16元', 'published', ?),
      ('deal-pending', '某待审站', '待审通告', '100元', 'pending', ?),
      ('deal-offline', '某下架站', '下架通告', '100元', 'offline', ?),
      ('deal-expired', '某过期站', '过期通告', '100元', 'published', ?)
  `).run(future, future, future, past)

  db.prepare(`
    INSERT INTO token_keys (id, provider, models, verdict, deal_status, source, first_seen_at) VALUES
      ('k-pub', 'OpenAI', '["gpt-4o"]', 'valid', 'published', 'official', 1700000000),
      ('k-hidden', 'HiddenCo', '["secret-model"]', 'valid', 'hidden', 'official', 1700000000),
      ('k-pend', 'PendCo', '["pending-model"]', 'valid', 'pending', 'official', 1700000000),
      ('k-dead', 'DeadCo', '["dead-model"]', 'dead', 'published', 'official', 1700000000)
  `).run()

  return db
}

describe('AI 助手公开语料隔离（防隐私泄露）', () => {
  it('只收录游客可见的公开数据，排除私有/锁定/回收站/未过审/过期内容', () => {
    const docs = loadPublicDocs(createTestDb() as unknown as Parameters<typeof loadPublicDocs>[0])
    const allText = docs.map((d) => `${d.title} ${d.text} ${d.url}`).join('\n')

    // 应当收录
    expect(allText).toContain('公开AI工具')
    expect(allText).toContain('公众号排版提示词')
    expect(allText).toContain('实名送16元')
    expect(allText).toContain('OpenAI 福利 Key')

    // 绝不可收录
    const forbidden = [
      '私藏银行后台', 'secret-internal', '继承锁定目录里的站点', 'inherited-secret',
      'row-locked', 'pool-only', '精选集池条目', '普通用户的私人书签', 'user2-private',
      '内部机密提示词', '内部密钥机密内容', '回收站里的提示词', '锁定文件夹提示词', '普通用户提示词',
      '待审通告', '下架通告', '过期通告',
      'HiddenCo', 'PendCo', 'DeadCo', 'secret-model', 'pending-model', 'dead-model',
    ]
    for (const f of forbidden) {
      expect(allText).not.toContain(f)
    }
  })

  it('详情链接格式正确且不含明文 Key 字段', () => {
    const docs = loadPublicDocs(createTestDb() as unknown as Parameters<typeof loadPublicDocs>[0])
    const dealDoc = docs.find((d) => d.id === 'deal:deal-live')
    expect(dealDoc?.url).toBe('/tokens/deal-live.html')
    const promptDoc = docs.find((d) => d.kind === 'prompt')
    expect(promptDoc?.url).toMatch(/^\/prompts\//)
    for (const d of docs) {
      expect(d.text).not.toMatch(/sk-[A-Za-z0-9]{16,}/)
    }
  })

  it('降级回复在模型不可用时也能给出可点击的站内/站外资料', () => {
    const docs = loadPublicDocs(createTestDb() as unknown as Parameters<typeof loadPublicDocs>[0])
    const fallback = buildFallbackReply('免费额度', docs.slice(0, 3) as AssistantDoc[])
    expect(fallback).toContain('http')
    expect(fallback.length).toBeGreaterThan(20)
  })

  it('后台模型接口地址白名单：只允许硅基流动与 AI Ping 官方 https，拒绝内网与第三方', () => {
    expect(normalizeAssistantBaseUrl('')).toBe('https://api.siliconflow.cn/v1')
    expect(normalizeAssistantBaseUrl('https://api.siliconflow.cn/v1/')).toBe('https://api.siliconflow.cn/v1')
    expect(normalizeAssistantBaseUrl('https://aiping.cn/api/v1')).toBe('https://aiping.cn/api/v1')
    expect(normalizeAssistantBaseUrl('http://api.siliconflow.cn/v1')).toBeNull()
    expect(normalizeAssistantBaseUrl('http://127.0.0.1:13000/v1')).toBeNull()
    expect(normalizeAssistantBaseUrl('https://evil.example.com/v1')).toBeNull()
    expect(normalizeAssistantBaseUrl('https://api.siliconflow.cn.evil.com/v1')).toBeNull()
  })
})
