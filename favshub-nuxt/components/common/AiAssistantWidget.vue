<template>
  <div v-if="available" class="ai-assistant-root">
    <!-- 收起态：桌面端为带文字胶囊；移动端（≤1024px）融入右侧悬浮按钮列（搜索上方），用同款 44px 圆钮 -->
    <button
      v-if="!open"
      type="button"
      class="ai-fab"
      title="AI 智能助手"
      aria-label="打开 AI 智能助手"
      @click="openPanel()"
    >
      <span class="ai-fab-dot" aria-hidden="true">
        <i class="ri-robot-2-fill"></i>
      </span>
      <span class="ai-fab-text">AI 智能助手</span>
    </button>

    <!-- 展开态：对话面板 -->
    <section v-else class="ai-panel" role="dialog" aria-label="AI 智能助手" @keydown.esc.stop="closePanel">
      <header class="ai-panel-header">
        <div class="ai-avatar" aria-hidden="true">
          <i class="ri-robot-2-fill"></i>
        </div>
        <div class="ai-header-info">
          <div class="ai-title">AI 智能助手</div>
          <div class="ai-subtitle">书签 · 提示词 · Token 渠道</div>
        </div>
        <button type="button" class="ai-close" aria-label="收起" @click="closePanel">
          <i class="ri-close-line"></i>
        </button>
      </header>

      <div class="ai-notice">
        基于本站公开资料智能检索（向量模型 bge-m3 + 大模型生成）。免费额度与活动时效请以详情页实时信息为准。
      </div>

      <div ref="scrollRef" class="ai-messages">
        <div
          v-for="(msg, idx) in messages"
          :key="idx"
          class="ai-msg-row"
          :class="msg.role === 'user' ? 'is-user' : 'is-ai'"
        >
          <div class="ai-bubble" v-html="renderMarkdown(msg.content)"></div>
          <div v-if="msg.sources && msg.sources.length" class="ai-sources">
            <a
              v-for="(s, sIdx) in msg.sources.slice(0, 5)"
              :key="sIdx"
              class="ai-source-chip"
              :href="s.url"
              :target="isExternal(s.url) ? '_blank' : undefined"
              :rel="isExternal(s.url) ? 'noopener noreferrer' : undefined"
            >
              <span class="ai-source-kind">{{ s.kindLabel }}</span>
              <span class="ai-source-title">{{ s.title }}</span>
            </a>
          </div>
        </div>
        <div v-if="sending" class="ai-msg-row is-ai">
          <div class="ai-bubble ai-thinking">
            <span class="ai-typing"><span></span><span></span><span></span></span>
            正在检索本站资料并生成回复…
          </div>
        </div>
      </div>

      <div class="ai-chips">
        <button
          v-for="chip in quickChips"
          :key="chip"
          type="button"
          class="ai-chip"
          :disabled="sending"
          @click="sendMessage(chip)"
        >
          {{ chip }}
        </button>
      </div>

      <form class="ai-input-bar" @submit.prevent="sendMessage(input)">
        <input
          v-model="input"
          type="text"
          class="ai-input"
          placeholder="输入你想找的书签、提示词或免费额度…"
          maxlength="500"
          :disabled="sending"
        >
        <button type="submit" class="ai-send" :disabled="sending || !input.trim()" aria-label="发送">
          <i class="ri-arrow-up-line"></i>
        </button>
      </form>

      <footer class="ai-footer">
        AI 生成内容仅供参考 · 向量支持：硅基流动 bge-m3
      </footer>
    </section>
  </div>
</template>

<script setup lang="ts">
interface AssistantSource {
  kind: string
  kindLabel: string
  title: string
  url: string
}

interface ChatItem {
  role: 'user' | 'assistant'
  content: string
  sources?: AssistantSource[]
}

const available = ref(false)
const open = ref(false)
const sending = ref(false)
const input = ref('')
const scrollRef = ref<HTMLElement | null>(null)

const messages = ref<ChatItem[]>([
  {
    role: 'assistant',
    content: '你好，我是 FavsHub 的 AI 智能助手。\n我可以帮你查找：\n· **书签工具**：在线工具、AI 网站、开发资源\n· **AI 提示词**：写作、编程、效率提示词模板\n· **免费 Token 渠道**：大模型免费额度、共享福利 Key、免费云服务器与域名\n\n直接告诉我你的需求就行。',
  },
])

const quickChips = [
  '有哪些免费的大模型 API？',
  '帮我找个写公众号的提示词',
  '推荐几个好用的在线工具',
  '哪里有免费的服务器或域名？',
]

function isExternal(url: string): boolean {
  return /^https?:\/\//i.test(url)
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 安全轻量 Markdown 渲染：先整体转义 HTML，再白名单转换链接/加粗/换行 */
function renderMarkdown(text: string): string {
  let s = escapeHtml(String(text || ''))
  // Markdown 链接 [text](url)：url 仅允许 http(s) 或站内 /
  s = s.replace(/\[([^\]]{1,120})\]\(([^)\s]{1,500})\)/g, (full, label: string, url: string) => {
    if (/^https?:\/\//i.test(url)) {
      return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`
    }
    if (url.startsWith('/')) {
      return `<a href="${url}">${label}</a>`
    }
    return label
  })
  // 裸链接
  s = s.replace(/(^|[\s（(])(https?:\/\/[^\s<）)]+)/g, (_m, pre: string, url: string) => {
    const clean = url.replace(/[，。；、]+$/, '')
    const tail = url.slice(clean.length)
    return `${pre}<a href="${clean}" target="_blank" rel="noopener noreferrer">${clean}</a>${tail}`
  })
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  s = s.replace(/\n/g, '<br>')
  return s
}

function scrollToBottom() {
  nextTick(() => {
    if (scrollRef.value) {
      scrollRef.value.scrollTop = scrollRef.value.scrollHeight
    }
  })
}

/**
 * 面板打开时临时隐藏高层级悬浮件（BackToTop z-index 999999、#floating-actions 内公告/搜索 FAB）。
 * 只改 visibility 不改 display：不干扰 Vue 对这些元素的 v-show，也不会触发外层 v-show="!isAnyModalOpen" 把自己隐藏。
 */
let hiddenEls: HTMLElement[] = []

function setOverlayFabHidden(hidden: boolean) {
  if (typeof document === 'undefined') return
  if (hidden) {
    const els = [
      document.getElementById('back-to-top-container'),
      document.getElementById('floating-actions'),
    ].filter((e): e is HTMLElement => !!e)
    for (const el of els) {
      if (el.style.visibility !== 'hidden') {
        el.style.visibility = 'hidden'
        hiddenEls.push(el)
      }
    }
  } else {
    restoreOverlayFabs()
  }
}

function restoreOverlayFabs() {
  for (const el of hiddenEls) {
    el.style.visibility = ''
  }
  hiddenEls = []
}

function closePanel() {
  open.value = false
  restoreOverlayFabs()
}

watch(open, (val) => {
  setOverlayFabHidden(val)
})

onBeforeUnmount(() => {
  restoreOverlayFabs()
})

function openPanel() {
  open.value = true
  setOverlayFabHidden(true)
  scrollToBottom()
}

async function sendMessage(text: string) {
  const content = String(text || '').trim()
  if (!content || sending.value) return
  input.value = ''
  messages.value.push({ role: 'user', content })
  sending.value = true
  scrollToBottom()

  try {
    const history = messages.value
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-7)
      .map((m) => ({ role: m.role, content: m.content }))

    const res = await fetch('/api/assistant/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: history }),
    })
    const data = await res.json()
    if (!res.ok) {
      messages.value.push({
        role: 'assistant',
        content: data?.error || data?.statusMessage || '抱歉，AI 服务暂时繁忙，请稍后再试。',
      })
    } else {
      messages.value.push({
        role: 'assistant',
        content: data.reply || '',
        sources: Array.isArray(data.sources) ? data.sources : [],
      })
    }
  } catch {
    messages.value.push({
      role: 'assistant',
      content: '网络似乎有点问题，请稍后重试。你也可以直接浏览 [Token 白嫖通告](/tokens) 或 [提示词](/prompts)。',
    })
  } finally {
    sending.value = false
    scrollToBottom()
  }
}

onMounted(async () => {
  try {
    const res = await fetch('/api/assistant/status')
    if (res.ok) {
      const data = await res.json()
      available.value = !!data?.enabled
    }
  } catch {
    available.value = false
  }
})
</script>

<style scoped>
.ai-assistant-root {
  position: relative;
  z-index: 10060;
}

.ai-fab {
  position: fixed;
  right: 20px;
  bottom: 190px;
  z-index: 10060;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 48px;
  padding: 0 18px 0 8px;
  border: none;
  border-radius: 999px;
  background: linear-gradient(135deg, #0d6e56 0%, #12876b 100%);
  color: #fff;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(13, 110, 86, 0.32), 0 2px 6px rgba(0, 0, 0, 0.12);
  transition: transform 0.18s ease, box-shadow 0.18s ease;
}

.ai-fab:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 28px rgba(13, 110, 86, 0.38), 0 3px 8px rgba(0, 0, 0, 0.14);
}

.ai-fab-dot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.2);
  font-size: 18px;
}

.ai-panel {
  position: fixed;
  right: 20px;
  bottom: 24px;
  z-index: 10060;
  width: 400px;
  max-width: calc(100vw - 24px);
  height: 590px;
  max-height: calc(100vh - 40px);
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border: 1px solid rgba(13, 110, 86, 0.14);
  border-radius: 18px;
  box-shadow: 0 18px 50px rgba(15, 40, 32, 0.2), 0 4px 14px rgba(0, 0, 0, 0.08);
  overflow: hidden;
}

.ai-panel-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  background: #fbfdfc;
  border-bottom: 1px solid #eef2f0;
}

.ai-avatar {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: #0d5c46;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  flex-shrink: 0;
}

.ai-header-info {
  flex: 1;
  min-width: 0;
}

.ai-title {
  font-size: 17px;
  font-weight: 700;
  color: #16241f;
}

.ai-subtitle {
  font-size: 12px;
  color: #7a8882;
  margin-top: 2px;
}

.ai-close {
  width: 32px;
  height: 32px;
  border: 1px solid #e5ebe8;
  border-radius: 50%;
  background: #fff;
  color: #5b6b64;
  font-size: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.ai-close:hover {
  background: #f2f6f4;
}

.ai-notice {
  margin: 0;
  padding: 9px 16px;
  background: #fdf6e3;
  color: #8a6418;
  font-size: 12px;
  line-height: 1.5;
  border-bottom: 1px solid #f5e7bf;
}

.ai-messages {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: #fbfcfc;
}

.ai-msg-row {
  display: flex;
  flex-direction: column;
  max-width: 88%;
}

.ai-msg-row.is-ai {
  align-self: flex-start;
  align-items: flex-start;
}

.ai-msg-row.is-user {
  align-self: flex-end;
  align-items: flex-end;
}

.ai-bubble {
  padding: 12px 14px;
  border-radius: 14px;
  font-size: 14px;
  line-height: 1.65;
  word-break: break-word;
}

.ai-msg-row.is-ai .ai-bubble {
  background: #fff;
  border: 1px solid #e6ece9;
  color: #24332d;
  border-top-left-radius: 4px;
}

.ai-msg-row.is-user .ai-bubble {
  background: #0d6e56;
  color: #fff;
  border-top-right-radius: 4px;
}

.ai-bubble :deep(a) {
  color: #0d6e56;
  text-decoration: underline;
  word-break: break-all;
}

.ai-bubble :deep(strong) {
  font-weight: 700;
}

.ai-thinking {
  color: #7a8882 !important;
}

.ai-typing {
  display: inline-flex;
  gap: 3px;
  margin-right: 6px;
}

.ai-typing span {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #0d6e56;
  display: inline-block;
  animation: ai-bounce 1.2s infinite ease-in-out;
}

.ai-typing span:nth-child(2) { animation-delay: 0.15s; }
.ai-typing span:nth-child(3) { animation-delay: 0.3s; }

@keyframes ai-bounce {
  0%, 80%, 100% { opacity: 0.3; }
  40% { opacity: 1; }
}

.ai-sources {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 6px;
  width: 100%;
}

.ai-source-chip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background: #f2f8f5;
  border: 1px solid #d9ece4;
  border-radius: 8px;
  font-size: 12px;
  color: #1d4b3c;
  text-decoration: none;
}

.ai-source-chip:hover {
  background: #e4f3ec;
}

.ai-source-kind {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 4px;
  background: #0d6e56;
  color: #fff;
  font-size: 11px;
}

.ai-source-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ai-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 16px;
  border-top: 1px solid #f0f3f2;
  background: #fff;
}

.ai-chip {
  padding: 6px 12px;
  border: 1px solid #e2e8e5;
  border-radius: 999px;
  background: #fff;
  color: #4d5d56;
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s, background 0.15s;
}

.ai-chip:hover:not(:disabled) {
  border-color: #0d6e56;
  color: #0d6e56;
  background: #f4fbf8;
}

.ai-chip:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.ai-input-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px 6px;
  background: #fff;
}

.ai-input {
  flex: 1;
  height: 44px;
  padding: 0 18px;
  border: 1.5px solid #2b5e4d;
  border-radius: 999px;
  font-size: 14px;
  color: #1d2d26;
  outline: none;
  background: #fff;
}

.ai-input:focus {
  border-color: #0d6e56;
  box-shadow: 0 0 0 3px rgba(13, 110, 86, 0.12);
}

.ai-send {
  width: 44px;
  height: 44px;
  border: none;
  border-radius: 50%;
  background: #0b4f3c;
  color: #fff;
  font-size: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.ai-send:disabled {
  background: #a9beb5;
  cursor: not-allowed;
}

.ai-footer {
  text-align: center;
  font-size: 11px;
  color: #9aa7a1;
  padding: 4px 12px 10px;
  background: #fff;
}

@media (max-width: 1024px) {
  /* 移动端融入右侧悬浮按钮列（中心线 centerX=333，right:35px）：
     实测该列占位：底栏胶囊 12~62、↑ 97~137、铃铛 176~220、搜索 230~274（单位均为距屏幕底 px）。
     搜索上方 286px 处是唯一完整空档 → 圆钮放这里，与搜索间距 12px，整列依次为 AI → 搜索 → 铃铛 → ↑ */
  .ai-fab {
    left: auto;
    right: 35px;
    bottom: calc(286px + env(safe-area-inset-bottom, 0px));
    width: 44px;
    height: 44px;
    padding: 0;
    border-radius: 50%;
    justify-content: center;
    box-shadow: 0 4px 14px rgba(13, 110, 86, 0.28), 0 1px 4px rgba(0, 0, 0, 0.12);
  }
  .ai-fab-dot {
    width: 44px;
    height: 44px;
    background: transparent;
    font-size: 21px;
  }
  .ai-fab-text {
    display: none;
  }
  /* 面板从底部弹出且停在底栏上方（底栏顶在 distBottom≈62），输入框不被遮挡 */
  .ai-panel {
    right: 12px;
    left: 12px;
    bottom: calc(70px + env(safe-area-inset-bottom, 0px));
    width: auto;
    max-width: none;
    height: min(68vh, 560px);
    max-height: calc(100vh - 140px);
  }
}
</style>
