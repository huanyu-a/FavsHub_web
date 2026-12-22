<template>
  <article class="keys-card" :class="{ 'is-dead': isDead }">
    <!-- 头：厂商首字母 fallback 块 + 名称 + 来源徽标（SOURCE_META 语义，照 local_server.py:85-89） -->
    <header class="keys-head">
      <div class="keys-brand">
        <span class="keys-icon-fallback">{{ initial }}</span>
        <h3 class="keys-provider" :title="providerName">{{ providerName }}</h3>
      </div>
      <span class="keys-src" :class="sourceMeta.cls">{{ sourceMeta.label }}</span>
    </header>

    <!-- B 类主体：脱敏形态等宽块 + 复制按钮（2026-10-08 二次调整：完整 key
         绝不明文渲染进 DOM，只经复制按钮进入剪贴板） -->
    <div v-if="!isGuide" class="keys-key">
      <i class="ri-key-2-line"></i>
      <code class="keys-key-value" :title="props.keyRow.key_masked">{{ displayKey || '••••••••' }}</code>
      <button
        v-if="copyable"
        type="button"
        class="keys-copy"
        :class="{ 'is-done': copied, 'is-failed': copyFailed }"
        :title="copied ? '已复制完整 Key' : (copyFailed ? 'Key 已失效或下架' : '复制完整 Key')"
        :aria-label="copied ? '已复制完整 Key' : (copyFailed ? 'Key 已失效' : '复制完整 Key')"
        @click="copyKey"
      >
        <i :class="copied ? 'ri-check-line' : (copyFailed ? 'ri-close-line' : 'ri-file-copy-line')"></i>
      </button>
    </div>

    <!-- C 类主体：回帖解锁指引块（无 key 行不出 key_masked / 置信） -->
    <div v-else class="keys-guide">
      <i class="ri-lock-2-line"></i>
      <span>key 需在原帖回复后可见，点击下方链接去论坛回复领取</span>
    </div>

    <!-- B 类：API 地址（存在才渲染）。
         base_url 有时把 key 写进路径/query（URL 即 key）：展示走服务端遮蔽版，
         完整地址经 copy 端点按需复制（与 Key 同一链路） -->
    <div v-if="!isGuide && props.keyRow.base_url" class="keys-baseurl">
      <span class="keys-baseurl-label">API 地址</span>
      <span class="keys-baseurl-value">{{ displayBaseUrl }}</span>
      <button
        type="button"
        class="keys-copy"
        :class="{ 'is-done': baseCopied }"
        :title="baseCopied ? '已复制 API 地址' : '复制 API 地址'"
        :aria-label="baseCopied ? '已复制 API 地址' : '复制 API 地址'"
        @click="copyBaseUrl"
      >
        <i :class="baseCopied ? 'ri-check-line' : 'ri-clipboard-line'"></i>
      </button>
    </div>
    <!-- models chips 前 3 + N（照 local_server.py:1076-1083）。C 类指引行同样渲染：
         模型名来自公开的帖子标题，不含任何 key 数据，且正是「值不值得去回帖」的
         决策信息（2026-10-09：指引行此前把已提取的 models 静默丢弃）。 -->
    <div v-if="visibleModels.length" class="keys-models">
      <span v-for="m in visibleModels" :key="m" class="keys-chip">{{ m }}</span>
      <span v-if="restModelCount > 0" class="keys-chip is-more">+{{ restModelCount }}</span>
    </div>

    <!-- B 类徽标行：verdict（07 F6 色语义）+ confidence（仅 B 类，照 local_server.py:1033-1037 的 C 类豁免） -->
    <div v-if="!isGuide" class="keys-badges">
      <span class="keys-badge" :class="verdictMeta.cls">{{ verdictMeta.label }}</span>
      <span class="keys-badge" :class="confidenceMeta.cls">{{ confidenceMeta.label }}</span>
      <!-- 社交证明：复制热度（copy 端点 +1，站点本地计数）。仅 >0 时显示，
           避免「已复制 0 次」这种反向劝退的文案；图标 + 数字，详情放 title -->
      <span v-if="copyHeat" class="keys-badge is-heat" :title="`累计被复制 ${props.keyRow.copy_count} 次`" :aria-label="`累计被复制 ${props.keyRow.copy_count} 次`">
        <i class="ri-file-copy-line"></i>{{ props.keyRow.copy_count }}
      </span>
      <!-- 探测新鲜度：紧贴状态徽标，图标 + 最短相对时间；完整说明放 title -->
      <span
        v-if="mounted && probeFreshness"
        class="keys-badge keys-fresh"
        :class="{ 'is-stale': probeFreshness.stale }"
        :title="probeFreshness.title"
        :aria-label="probeFreshness.title"
      >
        <i :class="probeFreshness.stale ? 'ri-alarm-warning-line' : 'ri-time-line'"></i>{{ probeFreshness.short }}
      </span>
    </div>

    <footer class="keys-foot">
      <!-- 可用性投票（2026-10-10，对照白嫖通告「还能用 / 已失效」投票）：
           B 类行才有真实 key 可判断可用性，C 类指引行不显示。
           一人一票、可改可撤；列表接口走 CDN 公开缓存不含 my_vote，
           故由父组件（keys.vue）挂载后经 /api/token-keys/my-votes 批量补拉传入。 -->
      <div v-if="!isGuide" class="keys-votes">
        <button
          type="button"
          class="keys-vote is-up"
          :class="{ 'is-mine': myVote === 'up' }"
          :disabled="voting"
          :aria-pressed="myVote === 'up'"
          :title="myVote === 'up' ? '点击取消「可用」投票' : '标记为可用（无需登录）'"
          @click="castVote('up')"
        >
          <i :class="myVote === 'up' ? 'ri-thumb-up-fill' : 'ri-thumb-up-line'"></i>
          <span class="keys-vote-count">{{ voteUp }}</span>
        </button>
        <button
          type="button"
          class="keys-vote is-down"
          :class="{ 'is-mine': myVote === 'down' }"
          :disabled="voting"
          :aria-pressed="myVote === 'down'"
          :title="myVote === 'down' ? '点击取消「不可用」投票' : '标记为不可用（无需登录）'"
          @click="castVote('down')"
        >
          <i :class="myVote === 'down' ? 'ri-thumb-down-fill' : 'ri-thumb-down-line'"></i>
          <span class="keys-vote-count">{{ voteDown }}</span>
        </button>
      </div>
      <a
        v-if="safeSourceUrl"
        class="keys-source"
        :href="safeSourceUrl"
        target="_blank"
        rel="noopener noreferrer nofollow"
        :title="props.keyRow.source_title || '查看原帖'"
      >
        <i class="ri-external-link-line"></i>原帖
      </a>
      <span v-if="postTimeText" class="keys-time" title="原帖发帖时间">
        <i class="ri-calendar-line"></i>{{ postTimeText }}
      </span>
      <span v-if="!isGuide && timeText" class="keys-time">
        <i class="ri-time-line"></i>{{ timeText }}
      </span>
      <!-- C 类：主按钮「去论坛回复领取」（与原帖同一 source_url，按钮强化 CTA） -->
      <a
        v-if="isGuide && safeSourceUrl"
        class="keys-cta"
        :href="safeSourceUrl"
        target="_blank"
        rel="noopener noreferrer nofollow"
      >
        <i class="ri-chat-3-line"></i>去论坛回复领取
      </a>

      <!-- 底部末行：复制/请求一次/删除操作组（空间不够时整组换行） -->
      <div
        v-if="(!isGuide && copyable) || canManage"
        class="keys-foot-end"
      >
        <!-- B 类底部操作组：复制 / 请求一次 /（管理员）删除，整体换行，避免按钮被拆散 -->
        <div v-if="(!isGuide && copyable) || canManage" class="keys-actions">
          <!-- B 类：主按钮「复制完整 Key」（明文仅进剪贴板，不在页面渲染；失效行给红反馈） -->
          <button
            v-if="!isGuide && copyable"
            type="button"
            class="keys-copy-main"
            :class="{ 'is-done': copied, 'is-failed': copyFailed }"
            :aria-label="copyFailed ? 'Key 已失效' : '复制完整 Key'"
            @click="copyKey"
          >
            <i :class="copied ? 'ri-check-line' : (copyFailed ? 'ri-close-line' : 'ri-file-copy-line')"></i>
            {{ copied ? '已复制' : (copyFailed ? 'Key 已失效' : '复制 Key') }}
          </button>

          <!-- B 类：请求一次（系统内置 prompt，真实生成请求；通过后标回有效） -->
          <button
            v-if="!isGuide && copyable"
            type="button"
            class="keys-test-btn"
            :class="`is-${testState}`"
            :disabled="testState === 'testing'"
            :title="testState === 'ok' ? '最近一次真实请求通过' : (testState === 'fail' ? '最近一次真实请求未通过' : '发送一次系统内置的真实请求')"
            @click="testKeyOnce"
          >
            <i :class="testState === 'testing' ? 'ri-loader-4-line' : (testState === 'ok' ? 'ri-checkbox-circle-line' : (testState === 'fail' ? 'ri-error-warning-line' : 'ri-send-plane-line'))"></i>
            {{ testState === 'testing' ? '请求中…' : '请求一次' }}
          </button>

          <!-- 管理员：删除这条 Key（清理失效 / 录错的条目） -->
          <button
            v-if="canManage"
            type="button"
            class="keys-admin-del"
            :disabled="deleting"
            title="管理员：删除这条 Key"
            @click="removeKey"
          >
            <i class="ri-delete-bin-line"></i>{{ deleting ? '删除中…' : '删除' }}
          </button>
        </div>
      </div>
    </footer>

    <p
      v-if="testMessage"
      class="keys-test-msg"
      :class="testState === 'ok' ? 'is-ok' : 'is-fail'"
      role="status"
      aria-live="polite"
    >
      {{ testMessage }}
    </p>
  </article>
</template>

<script setup lang="ts">
import { redactKeyLike } from '~/utils/key-redact'
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { copyText } from '~/utils/clipboard'

interface ITokenKeyRow {
  id: string
  key_masked: string
  verdict: string
  confidence: string
  provider: string
  base_url: string
  models: string[]
  source: string
  source_id: string
  source_tid: number | null
  source_url: string
  source_title: string
  first_seen_at: number | null
  last_probe_at: number | null
  post_time: string
  /** 复制热度（站点本地计数，copy 端点 +1）；非敏感，用于社交证明 */
  copy_count?: number
  /** 可用性投票计数（站点本地维护，key-votes.ts 事务内重算）；非敏感 */
  vote_up?: number
  vote_down?: number
}

const props = defineProps<{
  keyRow: ITokenKeyRow
  /** 当前访客的投票方向（父组件批量补拉后传入；null/undefined = 未投或未知） */
  myVote?: 'up' | 'down' | null
  /** 管理员（登录且 is_admin）才显示删除按钮 */
  canManage?: boolean
}>()

const emit = defineEmits<{
  deleted: [id: string]
}>()

/** 管理员删除：确认后走 DELETE /api/admin/token-keys/:id，成功后让父组件刷新列表 */
const deleting = ref(false)
async function removeKey() {
  if (deleting.value) return
  const name = props.keyRow.provider?.trim() || props.keyRow.key_masked || '这条 Key'
  if (typeof window !== 'undefined' && !window.confirm(`确定删除「${name}」这条 Key？删除后不可恢复。`)) return
  deleting.value = true
  try {
    await $fetch(`/api/admin/token-keys/${encodeURIComponent(props.keyRow.id)}`, {
      method: 'DELETE',
      credentials: 'include',
    })
    emit('deleted', props.keyRow.id)
  } catch (err: any) {
    const msg = String(err?.data?.data?.error || err?.data?.error || err?.data?.message || err?.message || '删除失败')
    window.alert(`删除失败：${msg}`)
  } finally {
    deleting.value = false
  }
}

/** C 类（回帖指引）行没有 key，主体与脚部整体换形 */
const isGuide = computed(() => props.keyRow.source === 'reply_visible_guide')
/** 请求一次通过后，卡片内立即把状态改成「有效」（DB 同写，刷新页面一致） */
const verdictOverride = ref<string | null>(null)
const effectiveVerdict = computed(() => verdictOverride.value || props.keyRow.verdict)
/** dead 整卡置灰（07 F6；先例 TokenDealCard.vue is-expired / local_server.py is-dead） */
const isDead = computed(() => effectiveVerdict.value === 'dead')

/** 卡面展示：压缩脱敏形态（前 6 + … + 后 4）—— 完整 masked 串过长会撑破
    移动端卡片；title 里保留完整形态。明文绝不渲染进 DOM / SSR payload。 */
const displayKey = computed(() => {
  const m = props.keyRow.key_masked || ''
  if (!m) return ''
  if (m.length <= 18) return m
  return `${m.slice(0, 6)}…${m.slice(-4)}`
})

/** API 地址展示：遮蔽嵌在路径 / query 里的 key 段（如 https://x.site/sk-xxx），
    只留前 6 + … + 后 4，规则与卡面 masked 一致；不含 key 形态的 URL 原样显示 */
// 脱敏规则来自真源 `~/utils/key-redact`（与服务端出口侧同一实现）。
// 原先这里自带一份正则，且抄的是**带宽松分支的旧版** —— `m.length <= 18 ? 原样显示 : 掩码`，
// 于是 11–18 字符的短密钥会被明文显示在这张卡上（服务端虽已先遮，但这是最后一层防御）。
const displayBaseUrl = computed(() => redactKeyLike(props.keyRow.base_url || ''))
/** 可复制：凡有脱敏形态的 B 类行都可复制（明文由 copy 端点按需下发） */
const copyable = computed(() => !!props.keyRow.key_masked)

// ── 可用性投票（2026-10-10）────────────────────────────────────
// 计数以服务端为权威：初值取列表响应（CDN 缓存 5 分钟），投票后用响应值覆盖；
// 父组件刷新（翻页 / 筛选）导致 props 变化时同步，避免本地值与服务端漂移。
const voteUp = ref(Number(props.keyRow.vote_up || 0))
const voteDown = ref(Number(props.keyRow.vote_down || 0))
const myVote = ref<'up' | 'down' | null>(props.myVote ?? null)
const voting = ref(false)

watch(() => props.keyRow.vote_up, (v) => { voteUp.value = Number(v || 0) })
watch(() => props.keyRow.vote_down, (v) => { voteDown.value = Number(v || 0) })
watch(() => props.myVote, (v) => { myVote.value = v ?? null })

/** 投票 / 取消 / 改票：服务端返回权威计数与 my_vote（同方向再点 = 取消）。
 *  失败（限频 429 / 已下架 404）静默不改本地状态 —— 用户可重试，不弹错误打断浏览。 */
async function castVote(direction: 'up' | 'down') {
  if (voting.value) return
  voting.value = true
  try {
    const res = await $fetch<{
      success: boolean
      my_vote: 'up' | 'down' | null
      vote_up: number
      vote_down: number
    }>(`/api/token-keys/${props.keyRow.id}/vote`, {
      method: 'POST',
      body: { vote: direction },
      credentials: 'include',
    })
    myVote.value = res?.my_vote ?? null
    voteUp.value = Number(res?.vote_up || 0)
    voteDown.value = Number(res?.vote_down || 0)
  } catch {
    // 静默失败（不改变本地状态）
  } finally {
    voting.value = false
  }
}

/** 复制状态反馈（1.6s 后复位）；clipboard API 不可用时降级 execCommand。
    copyFailed：行已下架/失效（copy 端点 404）——按钮短暂变「已失效」而非无响应 */
const copied = ref(false)
const copyFailed = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
function settleFeedback(done: boolean) {
  copied.value = done
  copyFailed.value = !done
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => { copied.value = false; copyFailed.value = false }, 1600)
}

/** 从 copy 端点取剪贴板数据（key_plain + 完整 base_url）；行不可见时抛错 */
async function fetchCopyPayload(): Promise<{ key_plain: string, base_url: string } | null> {
  try {
    const res = await $fetch<{ key_plain: string, base_url: string }>(`/api/token-keys/${props.keyRow.id}/copy`)
    return res || null
  } catch {
    return null
  }
}

async function copyKey() {
  if (copied.value || copyFailed.value) return
  const payload = await fetchCopyPayload()
  const text = payload?.key_plain || ''
  if (!text) {
    settleFeedback(false)
    return
  }
  const ok = await copyText(text)
  if (ok) {
    settleFeedback(true)
  }
}

/** 复制 API 地址（完整 base_url；列表返回的是遮蔽版，完整值同样经 copy 端点按需下发） */
const baseCopied = ref(false)
let baseCopiedTimer: ReturnType<typeof setTimeout> | undefined
async function copyBaseUrl() {
  if (baseCopied.value) return
  const payload = await fetchCopyPayload()
  const url = payload?.base_url || ''
  if (!url) {
    settleFeedback(false)
    return
  }
  const ok = await copyText(url)
  if (ok) {
    baseCopied.value = true
    clearTimeout(baseCopiedTimer)
    baseCopiedTimer = setTimeout(() => { baseCopied.value = false }, 1600)
  }
}

/** 请求一次：固定 prompt 的真实生成请求，内容全部由服务端内置 */
const testState = ref<'idle' | 'testing' | 'ok' | 'fail'>('idle')
const testMessage = ref('')
async function testKeyOnce() {
  if (testState.value === 'testing') return
  testState.value = 'testing'
  testMessage.value = ''
  try {
    const res = await $fetch<{
      success?: boolean
      ok?: boolean
      message?: string
      model?: string
      protocol?: string
      duration_ms?: number
    }>(`/api/token-keys/${encodeURIComponent(props.keyRow.id)}/test`, {
      method: 'POST',
      credentials: 'include',
    })
    if (res?.ok) {
      testState.value = 'ok'
      verdictOverride.value = 'valid'
      testMessage.value = res.message || '请求成功'
    } else {
      testState.value = 'fail'
      testMessage.value = res?.message || '请求失败'
    }
  } catch (err: any) {
    testState.value = 'fail'
    testMessage.value = String(
      err?.data?.data?.error || err?.data?.error || err?.data?.message || err?.message || '请求失败，请稍后再试',
    )
  }
}

/** 名称兜底链：provider → 帖标题 → 未知来源（local_server.py:91-94 无 provider 时兜底命名的先例） */
const providerName = computed(() => {
  return props.keyRow.provider?.trim() || props.keyRow.source_title?.trim() || '未知来源'
})
// 厂商首字母 fallback：**必须码点感知**取首字符 —— provider 名可能以 emoji
// （代理对）开头，charAt(0) 会截出孤立代理：SSR 侧 UTF-8 编码成 U+FFFD，
// 客户端保留半个代理对 → hydration mismatch（2026-10-08 实测修复）
const initial = computed(() => {
  const name = providerName.value || '?'
  return ([...name][0] || '?').toUpperCase()
})

// 来源徽标：post 绿 / aggregator_leak 灰 / reply_visible_guide 蓝（07 §3.2 ④ 表）
const SOURCE_META: Record<string, { label: string; cls: string }> = {
  post: { label: '帖子直提取', cls: 'src-ok' },
  aggregator_leak: { label: '聚合源泄漏', cls: 'src-muted' },
  reply_visible_guide: { label: '回帖解锁指引', cls: 'src-info' },
  manual: { label: '手动添加', cls: 'src-info' },
}
const sourceMeta = computed(() => {
  return SOURCE_META[props.keyRow.source] || { label: props.keyRow.source || '未知来源', cls: 'src-muted' }
})

// verdict 徽标：07 F6 权威口径 —— valid 绿 / quota·limited 黄 / dead 红且整卡置灰 / unknown·restricted 灰；
// 07 未点名的 blocked_by_waf·endpoint_unsupported 沿用 local_server.py:64-75 语义；
// tls_invalid 为 2026-10-09 新增（中转站证书过期/自签，请求死在 TLS 握手，与凭证无关）
const VERDICT_META: Record<string, { label: string; cls: string }> = {
  valid: { label: '有效', cls: 'is-ok' },
  limited: { label: '受限可用', cls: 'is-warn' },
  quota: { label: '额度受限', cls: 'is-warn' },
  restricted: { label: '受限', cls: 'is-muted' },
  blocked_by_waf: { label: 'WAF 拦截', cls: 'is-warn' },
  endpoint_unsupported: { label: '端点不支持', cls: 'is-muted' },
  tls_invalid: { label: 'TLS 异常', cls: 'is-warn' },
  dead: { label: '失效', cls: 'is-bad' },
  unknown: { label: '未知', cls: 'is-muted' },
}
const verdictMeta = computed(() => {
  return VERDICT_META[effectiveVerdict.value] || { label: effectiveVerdict.value || '未知', cls: 'is-muted' }
})

// confidence 徽标（(key, base_url) 配对置信度，仅 B 类）：high 绿 / medium 黄 / low 灰
const CONFIDENCE_META: Record<string, { label: string; cls: string }> = {
  high: { label: '置信 · 高', cls: 'is-ok' },
  medium: { label: '置信 · 中', cls: 'is-warn' },
  low: { label: '置信 · 低', cls: 'is-muted' },
}
const confidenceMeta = computed(() => {
  return CONFIDENCE_META[props.keyRow.confidence] || CONFIDENCE_META.low
})

/** 复制热度徽标：仅 copy_count > 0 时出现（社交证明，营销位）。
 *  0 次不显示——「已复制 0 次」是反向劝退文案。 */
const copyHeat = computed(() => {
  const n = Number(props.keyRow.copy_count || 0)
  return Number.isFinite(n) && n > 0
})

const modelList = computed(() => {
  const models = props.keyRow.models
  return Array.isArray(models) ? models.filter((m) => typeof m === 'string' && m.length > 0) : []
})
const visibleModels = computed(() => modelList.value.slice(0, 3))
const restModelCount = computed(() => Math.max(0, modelList.value.length - 3))

/** 原帖链接只放行 http(s)，避免异常数据把 href 变成 javascript: 等危险协议 */
const safeSourceUrl = computed(() => {
  const url = props.keyRow.source_url || ''
  return /^https?:\/\//i.test(url) ? url : ''
})

// token_keys 时间戳为秒级（沿爬虫语义，07 §4.3），页面渲染 ×1000。
// 统一按 UTC+8（站点受众时区）用纯 UTC 算术格式化 —— getFullYear/getHours
// 这类本地时区方法在 SSR（服务器时区）与客户端（用户时区）会差 8 小时，
// 造成 hydration mismatch（2026-10-08 实测修复）。
function formatTs(ts: number | null | undefined): string {
  if (!ts || ts <= 0) return ''
  const d = new Date(ts * 1000 + 8 * 3600 * 1000)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`
}

const timeText = computed(() => {
  const seen = formatTs(props.keyRow.first_seen_at)
  const probed = formatTs(props.keyRow.last_probe_at)
  if (seen && probed) return `收录 ${seen} · 探测 ${probed}`
  if (seen) return `收录 ${seen}`
  return probed ? `探测 ${probed}` : ''
})

/** 探测新鲜度：最短相对时间（刚刚 / N 分钟前 / N 小时前 / N 天前）+ 过期标记。
    这是本页的核心承诺——「key 是最近探过的」。用 Date.now() 计算，SSR 与客户端
    的 now 相差秒级，但相对文案对分钟级抖动不敏感（60s 内都是「刚刚」），
    且只影响一个 <span> 文本，不会造成结构性 mismatch。 */
const probeFreshness = computed(() => {
  const ts = props.keyRow.last_probe_at
  if (!ts || ts <= 0) return null
  const diffMin = Math.floor((Date.now() / 1000 - ts) / 60)
  let short: string
  if (diffMin < 1) short = '刚刚'
  else if (diffMin < 60) short = `${diffMin} 分钟前`
  else if (diffMin < 24 * 60) short = `${Math.floor(diffMin / 60)} 小时前`
  else short = `${Math.floor(diffMin / (24 * 60))} 天前`
  const stale = diffMin >= 24 * 60
  // > 24h 视为过期：徽标变灰提示「结论可能已失效」
  return {
    short,
    stale,
    title: stale ? `超过 24 小时未复探，结论可能已失效（${short}）` : `最近一次探测：${short}`,
  }
})

/** 客户端门控（与 useMobile/onNuxtReady 同纪律）：Date.now() 在 SSR 与 hydration
    之间可能跨越相对时间桶边界（如 59.9→60.1 分钟），导致文案不一致。徽标仅在
    mounted 后渲染，SSR 不出该节点，彻底消除 mismatch；代价是 hydration 后瞬现。 */
const mounted = ref(false)
onMounted(() => { mounted.value = true })

/** 原帖发帖时间：采集端原文字符串，展示时把 ISO（lastmod 兜底路径）规整为同形 */
const postTimeText = computed(() => {
  const raw = String(props.keyRow.post_time || '').trim()
  if (!raw) return ''
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/)
  return `原帖 ${m ? `${m[1]} ${m[2]}` : raw}`
})

onUnmounted(() => {
  clearTimeout(copiedTimer)
  clearTimeout(baseCopiedTimer)
})
</script>

<style scoped>
.keys-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  background: var(--surface-raised);
  border: 0.5px solid var(--border);
  border-radius: 14px;
  min-width: 0; /* grid/flex 子项防内容撑破（移动端适配） */
  max-width: 100%;
}
/* dead 整卡置灰标红：先例 local_server.py:509 .deal-card.is-dead 与 TokenDealCard.vue:202-204 is-expired */
.keys-card.is-dead {
  opacity: 0.6;
}

/* ── 头：厂商块 + 来源徽标 ── */
.keys-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.keys-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.keys-icon-fallback {
  width: 28px;
  height: 28px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: var(--text-secondary);
  background: var(--surface-sunken);
  box-shadow: inset 0 0 0 1px var(--border);
  flex-shrink: 0;
}
.keys-provider {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.keys-src {
  flex-shrink: 0;
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 6px;
  font-weight: 500;
}
.src-ok {
  background: color-mix(in srgb, var(--success) 12%, transparent);
  color: var(--success);
}
.src-muted {
  background: var(--surface-sunken);
  color: var(--text-tertiary);
}
.src-info {
  background: var(--primary-light);
  color: var(--primary);
}

/* ── B 类：完整 key 等宽块（明文公开可复制；无明文回退脱敏形态） ── */
.keys-key {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 12px;
  border-radius: 10px;
  background: var(--surface-sunken);
  border: 0.5px solid var(--border);
}
.keys-key i {
  color: var(--text-tertiary);
  font-size: 14px;
  flex-shrink: 0;
  margin-top: 1px;
}
.keys-key-value {
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 13px;
  color: var(--text-primary);
  word-break: break-all;
  min-width: 0;
  flex: 1;
}
.keys-copy {
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  border: 0.5px solid var(--border);
  background: var(--surface-raised);
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 14px;
  transition: background 0.18s cubic-bezier(0.22, 1, 0.36, 1), color 0.18s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}
.keys-copy:hover {
  color: var(--primary);
  border-color: var(--primary);
  background: var(--primary-light);
}
.keys-copy.is-done {
  color: var(--success);
  border-color: var(--success);
}
.keys-copy.is-failed {
  color: var(--danger);
  border-color: var(--danger);
}
.keys-copy:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}

/* ── C 类：回帖解锁指引块（风格对齐 TokenDealCard 的 deal-quota 软底语法） ── */
.keys-guide {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--primary) 6%, var(--surface-sunken));
  border-left: 3px solid color-mix(in srgb, var(--primary) 75%, transparent);
  font-size: 13px;
  line-height: 1.55;
  color: var(--text-secondary);
}
.keys-guide i {
  color: var(--primary);
  font-size: 15px;
  margin-top: 1px;
}

/* ── B 类：API 地址 + models chips ── */
.keys-baseurl {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  min-width: 0;
  flex-wrap: wrap;
}
.keys-baseurl-label {
  color: var(--text-tertiary);
  flex-shrink: 0;
}
.keys-baseurl-value {
  color: var(--text-secondary);
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
}
.keys-models {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.keys-chip {
  font-size: 12px;
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--surface-sunken);
  color: var(--text-secondary);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.keys-chip.is-more {
  color: var(--text-tertiary);
}

/* ── 徽标行：verdict + confidence ── */
.keys-badges {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.keys-badge {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 6px;
  font-weight: 500;
}
.is-ok {
  background: color-mix(in srgb, var(--success) 12%, transparent);
  color: var(--success);
}
.is-warn {
  background: color-mix(in srgb, var(--warning) 12%, transparent);
  color: var(--warning);
}
.is-bad {
  background: color-mix(in srgb, var(--danger) 12%, transparent);
  color: var(--danger);
}
.is-muted {
  background: var(--surface-sunken);
  color: var(--text-tertiary);
}
/* 复制热度徽标：暖橙，弱于 verdict（verdict 才是主状态），但可一眼看见「有人用过」 */
.keys-badge.is-heat {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--primary);
  background: var(--primary-light);
}
.keys-badge.is-heat i { font-size: 12px; }

/* ── 脚：原帖链接 + 时间 + 揭示按钮 / 领取 CTA ── */
.keys-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 10px;
  border-top: 0.5px solid var(--divider);
  margin-top: auto;
}
.keys-source {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 12px;
  color: var(--text-tertiary);
  text-decoration: none;
  transition: color 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}
.keys-source:hover { color: var(--primary); }
.keys-source i { font-size: 13px; }
.keys-time {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 12px;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}
.keys-time i { font-size: 13px; }
/* 探测新鲜度徽标：默认主色（新鲜），>24h 变灰 + 警示图标 */
.keys-fresh {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 12px;
  color: var(--primary);
  background: var(--primary-light);
  padding: 1px 7px;
  border-radius: 6px;
  font-weight: 500;
}
.keys-fresh i { font-size: 13px; }
.keys-fresh.is-stale {
  color: var(--text-tertiary);
  background: var(--surface-sunken);
}

/* C 类主按钮：主色实底，风格对齐 index.vue 的 .hero-publish */
.keys-cta {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 14px;
  border-radius: 10px;
  border: 0.5px solid var(--primary);
  background: var(--primary);
  color: var(--text-inverse);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  transition: background 0.18s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.18s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}
.keys-cta:hover {
  background: var(--primary-hover);
  border-color: var(--primary-hover);
  box-shadow: var(--shadow-sm);
}
.keys-cta:active { background: var(--primary-dark); border-color: var(--primary-dark); }
.keys-cta:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}

.keys-foot-end {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-left: auto;
  max-width: 100%;
}

.keys-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-left: 0;
}

/* B 类复制主按钮：主色实底 CTA（对齐 C 类 keys-cta 等位） */
.keys-copy-main {
  margin-left: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 14px;
  border-radius: 10px;
  border: 0.5px solid var(--primary);
  background: var(--primary);
  color: var(--text-inverse);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.18s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.18s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}
.keys-copy-main:hover {
  background: var(--primary-hover);
  border-color: var(--primary-hover);
  box-shadow: var(--shadow-sm);
}
.keys-copy-main:active { background: var(--primary-dark); border-color: var(--primary-dark); }
.keys-copy-main.is-done {
  background: color-mix(in srgb, var(--success) 90%, transparent);
  border-color: var(--success);
}
.keys-copy-main.is-failed {
  background: color-mix(in srgb, var(--danger) 90%, transparent);
  border-color: var(--danger);
}
.keys-copy-main:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.keys-copy-main i { font-size: 13px; }

/* B 类请求一次按钮：描边，与复制主按钮并排；请求中禁用，结果常驻卡片底部 */
.keys-test-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 12px;
  border-radius: 10px;
  border: 0.5px solid color-mix(in srgb, var(--primary) 60%, var(--border));
  background: var(--surface-raised);
  color: var(--primary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.18s cubic-bezier(0.22, 1, 0.36, 1), color 0.18s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}
.keys-test-btn:hover:not(:disabled) {
  background: var(--primary-light);
  border-color: var(--primary);
}
.keys-test-btn:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.keys-test-btn:disabled { opacity: 0.65; cursor: not-allowed; }
.keys-test-btn i { font-size: 13px; }
.keys-test-btn.is-testing i { animation: keys-test-spin 0.9s linear infinite; }
.keys-test-btn.is-ok {
  color: var(--success);
  border-color: var(--success);
  background: color-mix(in srgb, var(--success) 8%, transparent);
}
.keys-test-btn.is-fail {
  color: var(--danger);
  border-color: var(--danger);
  background: color-mix(in srgb, var(--danger) 8%, transparent);
}
@keyframes keys-test-spin { to { transform: rotate(360deg); } }
.keys-test-msg {
  display: flex;
  align-items: flex-start;
  margin: -2px 0 0;
  font-size: 12px;
  line-height: 1.5;
  word-break: break-word;
  color: var(--text-secondary);
}
.keys-test-msg.is-ok { color: var(--success); }
.keys-test-msg.is-fail { color: var(--danger); }

/* ── 可用性投票按钮：👍 可用 / 👎 不可用（对照白嫖通告投票按钮的 up/down 色语义） ── */
.keys-votes {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.keys-vote {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border-radius: 7px;
  border: 0.5px solid var(--border);
  background: var(--surface-raised);
  color: var(--text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background 0.18s cubic-bezier(0.22, 1, 0.36, 1), color 0.18s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}
.keys-vote i { font-size: 13px; }
.keys-vote.is-up i { color: var(--success); }
.keys-vote.is-down i { color: var(--danger); }
.keys-vote:hover:not(:disabled) { background: var(--surface-hover); }
.keys-vote:active:not(:disabled) { background: var(--surface-active); }
.keys-vote:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.keys-vote:disabled { opacity: 0.6; cursor: not-allowed; }
/* 已投高亮：与 TokenDealDetail 的 vote-btn.active 同色语义（绿=可用 / 红=不可用） */
.keys-vote.is-up.is-mine {
  border-color: var(--success);
  background: color-mix(in srgb, var(--success) 8%, transparent);
  color: var(--success);
}
.keys-vote.is-down.is-mine {
  border-color: var(--danger);
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  color: var(--danger);
}
.keys-vote-count { font-weight: 600; }

/* ── 管理员删除按钮：低调的描边按钮，只在 isAdmin 时出现 ── */
.keys-admin-del {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 10px;
  border-radius: 8px;
  border: 0.5px solid var(--border);
  background: transparent;
  color: var(--text-tertiary);
  font-size: 12px;
  cursor: pointer;
  transition: color 0.18s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.18s cubic-bezier(0.22, 1, 0.36, 1), background 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}
.keys-admin-del:hover {
  color: var(--danger);
  border-color: var(--danger);
  background: color-mix(in srgb, var(--danger) 8%, transparent);
}
.keys-admin-del:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.keys-admin-del:disabled { opacity: 0.6; cursor: not-allowed; }
.keys-admin-del i { font-size: 13px; }

/* 三个底部操作按钮统一高度（原删除按钮 padding 更小，视觉上矮一截） */
.keys-actions > button {
  height: 36px;
  padding-top: 0;
  padding-bottom: 0;
  box-sizing: border-box;
  border-radius: 10px;
}

/* ── 移动端：主按钮整行、时间行可换行（768px 与 keys 页断点一致） ── */
@media (max-width: 480px) {
  .keys-cta {
    width: 100%;
    justify-content: center;
    margin-left: 0;
    margin-top: 2px;
  }
  .keys-foot-end {
    width: 100%;
    margin-left: 0;
  }
  .keys-actions {
    width: auto;
    flex: 1 1 auto;
    margin-left: 0;
  }
  .keys-actions .keys-copy-main,
  .keys-actions .keys-test-btn {
    flex: 1 1 0;
    justify-content: center;
    margin-top: 2px;
  }
  .keys-foot {
    gap: 8px;
  }
}
</style>
