<template>
  <Teleport to="#floating-actions">
    <button
      v-if="isMobile && !isOpen"
      type="button"
      class="gs-mobile-launcher"
      aria-label="打开全站搜索"
      aria-keyshortcuts="Control+K Meta+K"
      title="全站搜索"
      @click="open"
    >
      <i class="ri-search-2-line" aria-hidden="true"></i>
    </button>
  </Teleport>

  <Teleport to="body">
    <Transition name="gs-fade">
      <div v-if="isOpen" class="gs-backdrop" @mousedown.self="close">
        <section
          class="gs-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="global-search-title"
          @keydown="trapFocus"
        >
          <h2 id="global-search-title" class="gs-sr-only">全站搜索</h2>

          <header class="gs-search-header">
            <!-- 搜索引擎切换：与 PC 端搜索栏同款 —— 图标按钮嵌在输入框左侧，点击展开引擎网格 -->
            <div class="gs-engine-picker">
              <button
                type="button"
                class="gs-engine-trigger"
                title="切换搜索引擎"
                aria-label="切换搜索引擎"
                :aria-expanded="showEngineDropdown"
                @click="showEngineDropdown = !showEngineDropdown"
              >
                <img
                  :src="currentEngine?.icon || '/images/placeholder-icon.svg'"
                  :alt="currentEngine?.label || currentEngine?.name || '搜索引擎'"
                  class="gs-engine-trigger-icon"
                >
                <i class="ri-arrow-down-s-line gs-engine-trigger-caret" aria-hidden="true"></i>
              </button>
              <div v-if="showEngineDropdown" class="gs-engine-dropdown-wrap">
                <SearchEngineDropdown
                  :engines="engines"
                  :visible="showEngineDropdown"
                  @select="selectEngine"
                  @manage="openEngineDialog"
                />
              </div>
            </div>
            <input
              ref="inputRef"
              v-model="query"
              type="search"
              class="gs-input"
              placeholder="搜索书签、精选集、提示词、Token 通告…"
              aria-label="全站搜索关键词"
              aria-autocomplete="list"
              aria-controls="global-search-listbox"
              :aria-expanded="hasResults"
              :aria-activedescendant="activeDescendantId"
              role="combobox"
              autocomplete="off"
              spellcheck="false"
              maxlength="80"
              @keydown="handleInputKeydown"
            >
            <i v-if="loading" class="ri-loader-4-line gs-spinner" aria-hidden="true"></i>
            <button type="button" class="gs-close" aria-label="关闭搜索" @click="close">
              <i class="ri-close-line" aria-hidden="true"></i>
            </button>
          </header>

          <div class="gs-scope-bar">
            <span>当前权限范围内的全站内容</span>
            <span class="gs-scope-count">{{ normalizedQuery ? `${total} 条匹配` : '最近与快捷入口' }}</span>
          </div>

          <div class="gs-results">
            <div v-if="errorMessage" class="gs-state gs-error" role="alert">
              <i class="ri-error-warning-line" aria-hidden="true"></i>
              <p>{{ errorMessage }}</p>
            </div>

            <div v-else-if="loading && !hasResults" class="gs-state">
              <i class="ri-loader-4-line gs-spinner" aria-hidden="true"></i>
              <p>正在搜索全站内容…</p>
            </div>

            <div
              v-else-if="hasResults"
              id="global-search-listbox"
              class="gs-result-groups"
              role="listbox"
              aria-label="搜索结果"
            >
              <section
                v-for="meta in visibleGroups"
                :key="meta.key"
                class="gs-group"
                role="group"
                :aria-label="meta.label"
              >
                <h3 class="gs-group-title">
                  <span><i :class="meta.icon" aria-hidden="true"></i>{{ meta.label }}</span>
                  <span>{{ groups[meta.key].length }}</span>
                </h3>
                <button
                  v-for="(result, localIndex) in groups[meta.key]"
                  :id="`global-search-option-${resultIndex(meta.key, localIndex)}`"
                  :key="`${result.type}:${result.id}`"
                  type="button"
                  class="gs-result"
                  :class="{ active: activeIndex === resultIndex(meta.key, localIndex) }"
                  role="option"
                  :aria-selected="activeIndex === resultIndex(meta.key, localIndex)"
                  tabindex="-1"
                  @mouseenter="activeIndex = resultIndex(meta.key, localIndex)"
                  @click="selectResult(result)"
                >
                  <span class="gs-result-icon">
                    <img
                      v-if="resultFavicon(result)"
                      :src="resultFavicon(result)!"
                      :alt="''"
                      class="gs-result-favicon"
                      loading="lazy"
                      @error="onFaviconError"
                    >
                    <i v-else :class="meta.icon" aria-hidden="true"></i>
                  </span>
                  <span class="gs-result-copy">
                    <span class="gs-result-title">{{ result.title }}</span>
                    <span v-if="result.subtitle" class="gs-result-subtitle">{{ result.subtitle }}</span>
                  </span>
                  <i
                    :class="result.external ? 'ri-external-link-line' : 'ri-arrow-right-line'"
                    class="gs-result-arrow"
                    aria-hidden="true"
                  ></i>
                </button>
              </section>
            </div>

            <template v-else-if="noResults">
              <div class="gs-state gs-empty">
                <i class="ri-search-eye-line" aria-hidden="true"></i>
                <p>没有找到与“{{ normalizedQuery }}”相关的内容</p>
                <span>试试更短的关键词，或从下面的页面入口继续浏览。</span>
              </div>
              <section class="gs-shortcuts">
                <h3 class="gs-section-title">分类与页面</h3>
                <div class="gs-quick-grid">
                  <button
                    v-for="link in quickLinks"
                    :key="link.url"
                    type="button"
                    class="gs-quick-link"
                    @click="openQuickLink(link)"
                  >
                    <i :class="link.icon" aria-hidden="true"></i>
                    <span><strong>{{ link.title }}</strong><small>{{ link.subtitle }}</small></span>
                    <i class="ri-arrow-right-line" aria-hidden="true"></i>
                  </button>
                </div>
              </section>
            </template>

            <template v-else-if="!normalizedQuery">
              <section v-if="recentSearches.length" class="gs-recent-section">
                <div class="gs-section-heading">
                  <h3 class="gs-section-title">最近搜索</h3>
                  <button type="button" class="gs-text-button" @click="clearRecentSearches">清除</button>
                </div>
                <div class="gs-search-chips">
                  <button
                    v-for="term in recentSearches"
                    :key="term"
                    type="button"
                    class="gs-search-chip"
                    @mousedown.prevent
                    @click="applyRecent(term)"
                  >
                    <i class="ri-history-line" aria-hidden="true"></i>{{ term }}
                  </button>
                </div>
              </section>

              <section v-if="recentVisits.length" class="gs-recent-section">
                <div class="gs-section-heading">
                  <h3 class="gs-section-title">最近访问</h3>
                  <button type="button" class="gs-text-button" @click="clearRecentVisits">清除</button>
                </div>
                <div class="gs-recent-visits">
                  <button
                    v-for="visit in recentVisits"
                    :key="`${visit.type}:${visit.id}`"
                    type="button"
                    class="gs-result gs-recent-visit"
                    @click="selectResult(visit)"
                  >
                    <span class="gs-result-icon"><i :class="typeIcon(visit.type)" aria-hidden="true"></i></span>
                    <span class="gs-result-copy">
                      <span class="gs-result-title">{{ visit.title }}</span>
                      <span v-if="visit.subtitle" class="gs-result-subtitle">{{ visit.subtitle }}</span>
                    </span>
                    <span class="gs-visit-type">{{ typeLabel(visit.type) }}</span>
                  </button>
                </div>
              </section>

              <section class="gs-shortcuts">
                <h3 class="gs-section-title">分类与页面</h3>
                <div class="gs-quick-grid">
                  <button
                    v-for="link in quickLinks"
                    :key="link.url"
                    type="button"
                    class="gs-quick-link"
                    @click="openQuickLink(link)"
                  >
                    <i :class="link.icon" aria-hidden="true"></i>
                    <span><strong>{{ link.title }}</strong><small>{{ link.subtitle }}</small></span>
                    <i class="ri-arrow-right-line" aria-hidden="true"></i>
                  </button>
                </div>
              </section>
            </template>

            <!-- 浏览器历史：独立于站内搜索结果，空查询时显示最近记录，
                 有查询时按标题/URL 过滤（仅浏览器扩展激活时才有数据） -->
            <section v-if="browserHistory.length" class="gs-recent-section">
              <div class="gs-section-heading">
                <h3 class="gs-section-title">浏览器历史</h3>
                <span class="gs-section-count">{{ browserHistory.length }}</span>
              </div>
              <div class="gs-recent-visits">
                <a
                  v-for="item in browserHistory"
                  :key="item.url"
                  :href="item.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="gs-result gs-recent-visit"
                >
                  <span class="gs-result-icon">
                    <img
                      v-if="historyFavicon(item.url)"
                      :src="historyFavicon(item.url)!"
                      :alt="''"
                      class="gs-result-favicon"
                      loading="lazy"
                      @error="onFaviconError"
                    >
                    <i v-else class="ri-global-line" aria-hidden="true"></i>
                  </span>
                  <span class="gs-result-copy">
                    <span class="gs-result-title">{{ item.title || item.url }}</span>
                    <span v-if="item.url" class="gs-result-subtitle">{{ item.url }}</span>
                  </span>
                  <i class="ri-external-link-line gs-visit-type" aria-hidden="true"></i>
                </a>
              </div>
            </section>
            <!-- 书签建议：站内书签按关键词本地匹配（与 PC 端搜索栏的书签建议同源） -->
            <section v-if="bookmarkSuggestions.length" class="gs-recent-section">
              <div class="gs-section-heading">
                <h3 class="gs-section-title">书签</h3>
                <span class="gs-section-count">{{ bookmarkSuggestions.length }}</span>
              </div>
              <div class="gs-recent-visits">
                <a
                  v-for="item in bookmarkSuggestions"
                  :key="item.url"
                  :href="item.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="gs-result gs-recent-visit"
                >
                  <span class="gs-result-icon">
                    <img
                      v-if="historyFavicon(item.url)"
                      :src="historyFavicon(item.url)!"
                      :alt="''"
                      class="gs-result-favicon"
                      loading="lazy"
                      @error="onFaviconError"
                    >
                    <i v-else class="ri-bookmark-line" aria-hidden="true"></i>
                  </span>
                  <span class="gs-result-copy">
                    <span class="gs-result-title">{{ item.title }}</span>
                    <span class="gs-result-subtitle">{{ item.url }}</span>
                  </span>
                  <i class="ri-external-link-line gs-visit-type" aria-hidden="true"></i>
                </a>
              </div>
            </section>
          </div>

          <!-- 网页搜索：用当前引擎去搜网页。引擎切换按钮已移到搜索框内（与 PC 端一致）。 -->
          <div class="gs-web-search">
            <div class="gs-web-search-left">
              <span class="gs-web-engine-name">{{ currentEngine?.label || currentEngine?.name || '网页搜索' }}</span>
              <span class="gs-web-engine-hint">按 Enter 用该引擎搜索网页</span>
            </div>
            <div class="gs-web-search-right">
              <button
                type="button"
                class="gs-web-search-btn"
                :disabled="!normalizedQuery"
                @click="searchWeb"
              >
                <i class="ri-external-link-line" aria-hidden="true"></i>
                搜索网页
              </button>
            </div>
          </div>

          <footer class="gs-footer">
            <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
            <span><kbd>Enter</kbd> 打开</span>
            <span><kbd>Esc</kbd> 关闭</span>
            <span class="gs-footer-shortcut"><kbd>Ctrl</kbd><span>/</span><kbd>⌘</kbd><span>+</span><kbd>K</kbd></span>
          </footer>

          <div class="gs-sr-only" aria-live="polite">
            {{ liveMessage }}
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>

  <!-- 搜索引擎管理弹窗：与 PC 端搜索栏同一套结构与样式（全局 .engine-dialog-* 类） -->
  <Teleport to="body">
    <div
      v-if="showEngineDialog"
      id="search-engines-dialog"
      class="engine-dialog-overlay"
      @click.self="closeEngineDialog"
    >
      <div
        ref="engineDialogRef"
        class="engine-dialog-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="global-search-engines-dialog-title"
        @keydown="handleEngineDialogKeydown"
      >
        <button ref="engineDialogCloseRef" type="button" class="engine-dialog-close" aria-label="关闭搜索引擎设置" @click="closeEngineDialog">&times;</button>
        <h2 id="global-search-engines-dialog-title" class="engine-dialog-title">搜索引擎设置</h2>
        <div class="engine-dialog-body">
          <div v-for="cat in engineCategories" :key="cat.key" class="engine-dialog-category">
            <h3 class="engine-dialog-category-title">{{ cat.label }}</h3>
            <div class="engine-dialog-grid">
              <label
                v-for="engine in cat.engines"
                :key="engine.id"
                class="engine-dialog-item"
                :class="{ selected: enabledEngineIds.has(engine.id) }"
              >
                <input
                  type="checkbox"
                  :checked="enabledEngineIds.has(engine.id)"
                  @change="toggleEngine(engine)"
                >
                <div class="engine-dialog-item-content">
                  <img :src="engine.icon || '/images/placeholder-icon.svg'" :alt="engine.label || engine.name" class="engine-dialog-item-icon">
                  <span class="engine-dialog-item-name">{{ engine.label || engine.name }}</span>
                </div>
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import type { GlobalSearchGroup, GlobalSearchType } from '~/composables/useGlobalSearch'
import SearchEngineDropdown from './SearchEngineDropdown.vue'
import { resolveBookmarkIcon } from '~/utils/favicon'

const inputRef = ref<HTMLInputElement | null>(null)
const { isMobile } = useMobile()
const { showModal, hideModal } = useModalState()
const {
  isOpen,
  query,
  groups,
  loading,
  errorMessage,
  activeIndex,
  activeDescendantId,
  recentSearches,
  recentVisits,
  total,
  hasResults,
  noResults,
  quickLinks,
  open,
  close,
  applyRecentSearch,
  clearRecentSearches,
  clearRecentVisits,
  selectResult,
  openQuickLink,
  handleInputKeydown,
  handleGlobalKeydown,
} = useGlobalSearch()

// ── 网页搜索：引擎切换 + 跳转 ──────────────────────────────────
const searchEngineStore = useSearchEnginesStore()
const authStore = useAuthStore()

/**
 * 下拉里展示的引擎 = 后台勾选为「默认」的引擎（is_default=1）。
 *
 * 与 PC 端搜索栏完全一致（`pages/index.vue` 传的是
 * `searchEngineStore.defaultEngines.length > 0 ? defaultEngines : engines`）：
 * 引擎的取舍由后台「搜索引擎设置」控制，前端不自行决定展示哪些。
 */
const engines = computed(() => (
  searchEngineStore.defaultEngines.length > 0
    ? searchEngineStore.defaultEngines
    : searchEngineStore.engines
))
/** 全量引擎（管理弹窗里按分类列出） */
const allEngines = computed(() => searchEngineStore.engines)
const currentEngine = computed(() => searchEngineStore.currentEngine)
const showEngineDropdown = ref(false)

// ── 搜索引擎管理弹窗（与 PC 端 SearchBar 同一套交互与样式）──────
const showEngineDialog = ref(false)
const engineDialogRef = ref<HTMLElement | null>(null)
const engineDialogCloseRef = ref<HTMLButtonElement | null>(null)
const enabledEngineIds = ref(new Set<number>())

const engineCategories = computed(() => {
  const cats: Record<string, { key: string; label: string; engines: any[] }> = {
    SEARCH: { key: 'SEARCH', label: '通用搜索', engines: [] },
    AI: { key: 'AI', label: 'AI 搜索', engines: [] },
    SOCIAL: { key: 'SOCIAL', label: '社交媒体', engines: [] },
  }
  for (const e of allEngines.value) {
    const cat = e.category || 'SEARCH'
    if (cats[cat]) cats[cat].engines.push(e)
  }
  return Object.values(cats).filter(c => c.engines.length > 0)
})

watch(allEngines, (list) => {
  enabledEngineIds.value = new Set(
    list.filter(e => (e as any).is_default === 1 || (e as any).is_default === true).map(e => e.id)
  )
}, { immediate: true })

function selectEngine(engine: any) {
  searchEngineStore.setCurrentEngine(engine.id)
  showEngineDropdown.value = false
}

/** 「管理」按钮：打开前端弹窗（不再跳后台）——与 PC 端搜索栏一致 */
async function openEngineDialog() {
  showEngineDropdown.value = false
  showEngineDialog.value = true
  await nextTick()
  engineDialogCloseRef.value?.focus({ preventScroll: true })
}

async function closeEngineDialog() {
  showEngineDialog.value = false
  void searchEngineStore.fetchEngines()
  await nextTick()
}

function handleEngineDialogKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    void closeEngineDialog()
    return
  }
  if (event.key !== 'Tab') return

  const dialog = engineDialogRef.value
  if (!dialog) return
  const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
  )).filter(el => el.getAttribute('aria-hidden') !== 'true')
  if (focusable.length === 0) {
    event.preventDefault()
    return
  }
  const first = focusable[0]!
  const last = focusable[focusable.length - 1]!
  const active = document.activeElement
  if (event.shiftKey && (active === first || !dialog.contains(active))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
    event.preventDefault()
    first.focus()
  }
}

/** 勾选引擎 → 写回后台的 is_default（仅管理员可改，与 PC 端同一守卫） */
function toggleEngine(engine: any) {
  if (!authStore.isAdmin) {
    alert('仅管理员可修改搜索引擎默认状态')
    return
  }
  if (enabledEngineIds.value.has(engine.id)) enabledEngineIds.value.delete(engine.id)
  else enabledEngineIds.value.add(engine.id)
  enabledEngineIds.value = new Set(enabledEngineIds.value)
  $fetch(`/api/admin/search-engines/${engine.id}`, {
    method: 'PUT',
    body: { is_default: enabledEngineIds.value.has(engine.id) ? 1 : 0 }
  }).then(() => {
    void searchEngineStore.fetchEngines()
  }).catch(() => {
    if (enabledEngineIds.value.has(engine.id)) enabledEngineIds.value.delete(engine.id)
    else enabledEngineIds.value.add(engine.id)
    enabledEngineIds.value = new Set(enabledEngineIds.value)
    alert('操作失败，请稍后重试')
  })
}

function searchWeb() {
  if (!normalizedQuery.value || !currentEngine.value) return
  const url = currentEngine.value.url.replace('%s', encodeURIComponent(normalizedQuery.value))
  window.open(url, '_blank', 'noopener')
}

/**
 * 结果/历史的 favicon 地址。
 *
 * 走同源 `/api/favicon?domain=` 代理（服务端有本地缓存 + SSRF 防护），
 * 不用 Google 直连 —— 国内会被墙，且会拖慢面板打开。
 * 内网/私有域名解析不出图标时返回 null，调用方回落到类型图标。
 */
function resultFavicon(result: { url?: string }): string | null {
  return resolveBookmarkIcon(null, result?.url || null)
}

function historyFavicon(url: string | undefined): string | null {
  return resolveBookmarkIcon(null, url || null)
}

/** favicon 加载失败 → 隐藏 img，露出同一容器里的类型图标 */
function onFaviconError(event: Event) {
  const el = event.target as HTMLElement | null
  if (el) el.style.display = 'none'
}

// ── 浏览器历史（通过扩展读取；无扩展时为空）────────────────────
interface BrowserHistoryItem {
  url: string
  title: string
}
const browserHistoryAll = ref<BrowserHistoryItem[]>([])

// 站内书签（书签分组结果之外的补充来源，与 PC 端 SearchBar 的书签建议同源）
const bookmarksStore = useBookmarksStore()
const settingsStore = useSettingsStore()

/**
 * 站内书签建议：按标题/URL 匹配当前关键词。
 *
 * 与 PC 端搜索栏一致：站内搜索接口（/api/search）返回的是分组结果，
 * 书签建议是另一路「本地即匹配」的补充，移动端此前完全没有。
 * 同时遵守设置里的「书签建议」开关（PC 端同一口径）。
 */
const bookmarkSuggestions = computed<{ title: string; url: string }[]>(() => {
  if (!settingsStore.get('showBookmarkSuggestions', true)) return []
  const q = normalizedQuery.value.toLowerCase()
  if (!q) return []
  const out: { title: string; url: string }[] = []
  for (const b of bookmarksStore.bookmarks) {
    if (!b?.url) continue
    const title = b.title || b.url
    if (!title.toLowerCase().includes(q) && !b.url.toLowerCase().includes(q)) continue
    out.push({ title, url: b.url })
    if (out.length >= 10) break
  }
  return out
})

/**
 * 当前展示的浏览器历史。
 *
 * **参与查询匹配**：用户输入关键词后历史记录不该消失（此前它只在
 * `!normalizedQuery` 分支渲染，一输入就没了 —— 用户实测反馈）。
 * 这里对已加载的历史做本地过滤：标题或 URL 命中即保留，
 * 空查询时展示最近的一批。
 */
const browserHistory = computed<BrowserHistoryItem[]>(() => {
  // 遵守设置里的「历史建议」开关（与 PC 端搜索栏同一口径）
  if (!settingsStore.get('showHistorySuggestions', true)) return []
  const q = normalizedQuery.value.toLowerCase()
  const all = browserHistoryAll.value
  if (!q) return all.slice(0, 10)
  const hits = all.filter(item => (
    item.title.toLowerCase().includes(q) || item.url.toLowerCase().includes(q)
  ))
  return hits.slice(0, 10)
})

function sendExtensionMessage(action: string, extraParams: Record<string, any> = {}): Promise<any> {
  return new Promise((resolve) => {
    const requestId = Date.now().toString() + Math.random().toString(36).slice(2)
    let cleaned = false
    const cleanup = () => {
      if (cleaned) return
      cleaned = true
      window.removeEventListener('message', handler)
      clearTimeout(timeoutId)
    }
    const handler = (event: MessageEvent) => {
      if (event.data?.type === 'favshub-ext-response' && event.data?.requestId === requestId) {
        cleanup()
        resolve(event.data.payload)
      }
    }
    window.addEventListener('message', handler)
    window.postMessage({ type: 'favshub-ext-request', action, requestId, ...extraParams }, window.location.origin)
    const timeoutId = setTimeout(() => { cleanup(); resolve(null) }, 3000)
  })
}

/**
 * 读取浏览器历史。
 *
 * - 空查询：拉最近一批（用于「最近访问」区）
 * - 有查询：**带 text 参数向扩展请求**（与 PC 端 SearchBar 完全一致）——
 *   扩展侧用 chrome.history.search 精确匹配，能搜到本地全量历史；
 *   只靠前端拿 200 条再本地过滤会漏掉命中的旧记录。
 */
async function loadBrowserHistory(query = '') {
  if (!import.meta.client) return
  if (document.documentElement.getAttribute('data-favshub-ext') !== 'active') return
  try {
    const params: Record<string, any> = { text: query, maxResults: query ? 100 : 200 }
    if (query) params.startTime = Date.now() - 30 * 24 * 60 * 60 * 1000
    const res = await sendExtensionMessage('searchHistory', params)
    if (!res?.success || !Array.isArray(res.items)) return
    const domainCounts: Record<string, number> = {}
    const unique = new Map<string, BrowserHistoryItem>()
    for (const item of res.items) {
      if (!item?.url) continue
      let domain = ''
      try { domain = new URL(item.url).hostname } catch { continue }
      if (!domain) continue
      domainCounts[domain] = (domainCounts[domain] || 0) + 1
      if (domainCounts[domain] > 3) continue
      if (unique.has(item.url)) continue
      unique.set(item.url, { url: item.url, title: item.title || '' })
      if (unique.size >= 60) break
    }
    browserHistoryAll.value = [...unique.values()]
  } catch { /* 扩展不可用时静默 */ }
}

onMounted(() => {
  document.addEventListener('click', (e) => {
    // 引擎下拉挂在搜索框左侧的触发按钮里（.gs-engine-picker）
    if (!(e.target as HTMLElement).closest('.gs-engine-picker')) {
      showEngineDropdown.value = false
    }
  })
  void loadBrowserHistory()
  if (searchEngineStore.engines.length === 0) {
    void searchEngineStore.fetchEngines()
  }
})

const groupMeta: Array<{ key: GlobalSearchGroup; label: string; icon: string }> = [
  { key: 'bookmarks', label: '个人书签', icon: 'ri-bookmark-3-line' },
  { key: 'collections', label: '公开精选集', icon: 'ri-book-2-line' },
  { key: 'prompts', label: '提示词', icon: 'ri-chat-3-line' },
  { key: 'tokens', label: 'Token 通告', icon: ('ri-gift-' + '2-line') },
]

const normalizedQuery = computed(() => query.value.replace(/\s+/g, ' ').trim())

// 查询变化 → 带 text 参数重新向扩展请求浏览器历史（与 PC 端搜索栏同款，300ms 防抖）
let historyDebounceTimer: ReturnType<typeof setTimeout> | null = null
watch(normalizedQuery, (q) => {
  if (historyDebounceTimer) clearTimeout(historyDebounceTimer)
  historyDebounceTimer = setTimeout(() => {
    historyDebounceTimer = null
    void loadBrowserHistory(q)
  }, 300)
})
const visibleGroups = computed(() => groupMeta.filter(meta => groups.value[meta.key].length > 0))
const liveMessage = computed(() => {
  if (loading.value) return '正在搜索'
  if (errorMessage.value) return errorMessage.value
  if (noResults.value) return '没有找到匹配内容'
  if (normalizedQuery.value) return `找到 ${total.value} 条结果`
  return ''
})

const typeIcons: Record<GlobalSearchType, string> = {
  bookmark: 'ri-bookmark-3-line',
  collection: 'ri-book-2-line',
  prompt: 'ri-chat-3-line',
  token: ('ri-gift-' + '2-line'),
}

const typeLabels: Record<GlobalSearchType, string> = {
  bookmark: '书签',
  collection: '精选集',
  prompt: '提示词',
  token: '通告',
}

function typeIcon(type: GlobalSearchType): string {
  return typeIcons[type]
}

function typeLabel(type: GlobalSearchType): string {
  return typeLabels[type]
}

function resultIndex(group: GlobalSearchGroup, localIndex: number): number {
  const groupOffset = groupMeta.findIndex(meta => meta.key === group)
  let offset = 0
  for (let i = 0; i < groupOffset; i++) {
    offset += groups.value[groupMeta[i].key].length
  }
  return offset + localIndex
}

function applyRecent(term: string) {
  applyRecentSearch(term)
  nextTick(() => inputRef.value?.focus())
}

function trapFocus(event: KeyboardEvent) {
  if (event.key !== 'Tab') return
  const panel = event.currentTarget as HTMLElement
  const focusable = Array.from(panel.querySelectorAll<HTMLElement>(
    'input:not([disabled]), button:not([disabled]):not([tabindex="-1"]), [href], [tabindex]:not([tabindex="-1"])',
  )).filter(element => element.offsetParent !== null)
  if (!focusable.length) return

  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

let previouslyFocused: HTMLElement | null = null
let previousBodyOverflow = ''

watch(isOpen, async (openNow) => {
  if (!import.meta.client) return
  if (openNow) {
    previouslyFocused = document.activeElement as HTMLElement | null
    previousBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // 通知全局状态：隐藏右下角悬浮件（z-index 高于搜索面板）
    showModal('global-search')
    await nextTick()
    if (isOpen.value) inputRef.value?.focus()
  } else {
    document.body.style.overflow = previousBodyOverflow
    hideModal('global-search')
    const focusTarget = previouslyFocused
    previouslyFocused = null
    await nextTick()
    if (focusTarget?.isConnected) {
      focusTarget.focus()
    } else {
      document.querySelector<HTMLElement>('.gs-mobile-launcher')?.focus()
    }
  }
})

// 搜索引擎管理弹窗打开时同样隐藏悬浮件（弹窗 z-index 100005，低于悬浮件的 10004 之上层级）
watch(showEngineDialog, (openNow) => {
  if (!import.meta.client) return
  if (openNow) showModal('global-search-engines')
  else hideModal('global-search-engines')
})

onMounted(() => {
  document.addEventListener('keydown', handleGlobalKeydown, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleGlobalKeydown, true)
  if (document.body.style.overflow === 'hidden') {
    document.body.style.overflow = previousBodyOverflow
  }
})
</script>

<style scoped>
.gs-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.gs-backdrop {
  position: fixed;
  inset: 0;
  z-index: 10020;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  box-sizing: border-box;
  padding: min(12vh, 96px) 16px 24px;
  background: var(--overlay, rgba(0, 0, 0, 0.48));
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  font-family: var(--font-system, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
}

.gs-panel {
  width: min(720px, calc(100vw - 32px));
  max-height: min(76vh, 760px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: var(--text-primary);
  background: var(--surface-raised, var(--surface));
  border: 1px solid var(--border);
  border-radius: var(--radius-xl, 20px);
  box-shadow: var(--shadow-xl, 0 24px 80px rgba(0, 0, 0, 0.24));
  transform-origin: top center;
}

.gs-search-header {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
  padding: 16px 18px;
  border-bottom: 1px solid var(--border);
}

.gs-leading-icon {
  flex-shrink: 0;
  font-size: 22px;
  color: var(--color-primary, var(--primary));
}

/* ── 搜索引擎选择器（嵌在搜索框左侧，与 PC 端搜索栏同款）───────── */
.gs-engine-picker {
  position: relative;
  flex-shrink: 0;
}
.gs-engine-trigger {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px 5px 3px 3px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface-raised);
  cursor: pointer;
  transition: border-color 140ms, background 140ms;
}
.gs-engine-trigger:hover {
  border-color: var(--border-focus);
  background: var(--surface-hover);
}
.gs-engine-trigger:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}
.gs-engine-trigger-icon {
  width: 20px;
  height: 20px;
  border-radius: 4px;
  object-fit: contain;
}
.gs-engine-trigger-caret {
  font-size: 14px;
  color: var(--text-tertiary);
}

.gs-input {
  min-width: 0;
  flex: 1;
  box-sizing: border-box;
  padding: 4px 0;
  border: 0;
  outline: 0;
  color: var(--text-primary);
  background: transparent;
  font: inherit;
  font-size: 18px;
  line-height: 1.5;
  appearance: none;
}

.gs-input::-webkit-search-cancel-button { display: none; }
.gs-input::placeholder { color: var(--text-tertiary); }
.gs-search-header:focus-within { box-shadow: inset 0 -2px var(--color-primary, var(--primary)); }

.gs-close {
  width: 34px;
  height: 34px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm, 8px);
  color: var(--text-secondary);
  background: var(--surface-sunken);
  cursor: pointer;
  font-size: 20px;
  transition: color 160ms ease, background 160ms ease;
}

.gs-close:hover { color: var(--text-primary); background: var(--surface-hover); }

.gs-scope-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
  padding: 8px 20px;
  color: var(--text-tertiary);
  background: var(--surface-sunken);
  font-size: 12px;
}

.gs-scope-count { color: var(--text-secondary); }

.gs-results {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 10px;
  scrollbar-width: thin;
  scrollbar-color: var(--border) transparent;
}

.gs-group + .gs-group { margin-top: 10px; }

.gs-group-title,
.gs-section-title {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.gs-group-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px 6px;
}

.gs-group-title > span:first-child { display: inline-flex; align-items: center; gap: 7px; }
.gs-group-title i { color: var(--color-primary, var(--primary)); font-size: 14px; }

.gs-result {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  box-sizing: border-box;
  padding: 10px;
  border: 0;
  border-radius: var(--radius-md, 12px);
  color: var(--text-primary);
  background: transparent;
  text-align: left;
  cursor: pointer;
  font: inherit;
  transition: background 140ms ease, box-shadow 140ms ease;
}

.gs-result:hover { background: var(--surface-hover); }
.gs-result.active {
  background: var(--surface-selected, var(--primary-light));
  box-shadow: inset 3px 0 var(--color-primary, var(--primary));
}

.gs-result-icon {
  width: 38px;
  height: 38px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  color: var(--color-primary, var(--primary));
  background: var(--primary-light, var(--surface-sunken));
  font-size: 18px;
}

/* favicon：填满图标位，加载失败时 JS 隐藏 img，露出同容器里的类型图标 */
.gs-result-favicon {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  object-fit: contain;
  background: transparent;
}

.gs-result-copy { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 3px; }
.gs-result-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; font-weight: 550; }
.gs-result-subtitle { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-tertiary); font-size: 12px; }
.gs-result-arrow { flex-shrink: 0; color: var(--text-tertiary); font-size: 16px; }
.gs-result.active .gs-result-arrow { color: var(--color-primary, var(--primary)); }

.gs-state {
  min-height: 132px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px 16px;
  color: var(--text-secondary);
  text-align: center;
}

.gs-state > i { color: var(--text-tertiary); font-size: 28px; }
.gs-state p { margin: 0; color: var(--text-primary); font-size: 14px; }
.gs-state span { max-width: 420px; color: var(--text-tertiary); font-size: 12px; line-height: 1.6; }
.gs-error > i { color: var(--danger); }

.gs-recent-section + .gs-recent-section,
.gs-recent-section + .gs-shortcuts,
.gs-shortcuts + .gs-recent-section { margin-top: 16px; }
.gs-shortcuts { padding: 4px 0 6px; }
.gs-empty + .gs-shortcuts { padding-top: 0; }
.gs-section-heading { display: flex; align-items: center; justify-content: space-between; padding: 4px 10px 8px; }
.gs-section-count { color: var(--text-tertiary); font-size: 11px; }
.gs-shortcuts > .gs-section-title { display: block; padding: 4px 10px 8px; }

.gs-text-button {
  padding: 2px 4px;
  border: 0;
  color: var(--text-tertiary);
  background: transparent;
  cursor: pointer;
  font: inherit;
  font-size: 12px;
}
.gs-text-button:hover { color: var(--color-primary, var(--primary)); }

.gs-search-chips { display: flex; flex-wrap: wrap; gap: 8px; padding: 0 10px; }
.gs-search-chip {
  max-width: 100%;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 999px;
  color: var(--text-secondary);
  background: var(--surface-sunken);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gs-search-chip:hover { color: var(--color-primary, var(--primary)); border-color: var(--border-focus); }

.gs-recent-visits { display: flex; flex-direction: column; gap: 2px; }
.gs-visit-type { flex-shrink: 0; color: var(--text-tertiary); font-size: 11px; }

.gs-quick-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; padding: 0 4px; }
.gs-quick-link {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md, 12px);
  color: var(--text-secondary);
  background: var(--surface-sunken);
  cursor: pointer;
  text-align: left;
  font: inherit;
  transition: border-color 140ms ease, background 140ms ease;
}
.gs-quick-link:hover { border-color: var(--border-focus); background: var(--surface-hover); }
.gs-quick-link > i:first-child { flex-shrink: 0; color: var(--color-primary, var(--primary)); font-size: 19px; }
.gs-quick-link > i:last-child { flex-shrink: 0; color: var(--text-tertiary); }
.gs-quick-link > span { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 3px; }
.gs-quick-link strong { overflow: hidden; color: var(--text-primary); font-size: 13px; font-weight: 550; text-overflow: ellipsis; white-space: nowrap; }
.gs-quick-link small { overflow: hidden; color: var(--text-tertiary); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }

/* ── 网页搜索栏 ────────────────────────────────────────────── */
.gs-web-search {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 16px;
  border-top: 1px solid var(--border);
  background: var(--surface-sunken);
}
.gs-web-search-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.gs-web-engine-name {
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gs-web-engine-hint {
  color: var(--text-tertiary);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gs-web-search-right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.gs-web-search-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--color-primary, var(--primary));
  background: var(--surface-raised);
  font-size: 12px;
  cursor: pointer;
  transition: background 140ms, border-color 140ms;
}
.gs-web-search-btn:hover:not(:disabled) {
  background: var(--surface-hover);
  border-color: var(--border-focus);
}
.gs-web-search-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
/* 引擎下拉：挂在搜索框左侧的触发按钮下方（与 PC 端搜索栏同款：点击图标弹出网格）。
   SearchEngineDropdown 自身是 absolute 定位（left:0; top:100%），
   这里给它一个相对定位的包裹层，并用固定宽度让它不随触发按钮挤压。 */
.gs-engine-dropdown-wrap {
  position: absolute;
  left: 0;
  top: 100%;
  z-index: 30;
  margin-top: 6px;
}
.gs-engine-dropdown-wrap :deep(.search-engine-dropdown) {
  position: relative;
  left: auto;
  top: auto;
  width: min(420px, calc(100vw - 48px));
  margin-top: 0;
  padding: 12px;
  background: var(--surface-raised);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-lg, 0 8px 24px rgba(0,0,0,0.12));
}
/* 网格列宽与标签截断由 SearchEngineDropdown 组件自身的 scoped 样式负责（PC/移动同款） */

.gs-footer {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-shrink: 0;
  padding: 10px 18px;
  border-top: 1px solid var(--border);
  color: var(--text-tertiary);
  background: var(--surface-sunken);
  font-size: 11px;
}
.gs-footer > span { display: inline-flex; align-items: center; gap: 4px; }
.gs-footer-shortcut { margin-left: auto; }
.gs-footer kbd {
  min-width: 20px;
  box-sizing: border-box;
  padding: 2px 5px;
  border: 1px solid var(--border);
  border-bottom-color: var(--border-focus);
  border-radius: 5px;
  color: var(--text-secondary);
  background: var(--surface-raised);
  font: inherit;
  text-align: center;
}

.gs-spinner { animation: gs-spin 800ms linear infinite; }

/* 移动端启动按钮：位置由 #floating-actions 统一容器控制（与公告 FAB 同列堆叠） */
.gs-mobile-launcher {
  display: none;
  width: 44px;
  height: 44px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 14px;
  color: var(--text-inverse);
  background: var(--color-primary, var(--primary));
  box-shadow: var(--shadow-md);
  cursor: pointer;
  font-size: 20px;
}

.gs-close:focus-visible,
.gs-result:focus-visible,
.gs-text-button:focus-visible,
.gs-search-chip:focus-visible,
.gs-quick-link:focus-visible,
.gs-mobile-launcher:focus-visible {
  outline: 2px solid var(--color-primary, var(--primary));
  outline-offset: 2px;
}

.gs-fade-enter-active,
.gs-fade-leave-active { transition: opacity 180ms ease; }
.gs-fade-enter-active .gs-panel,
.gs-fade-leave-active .gs-panel { transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1); }
.gs-fade-enter-from,
.gs-fade-leave-to { opacity: 0; }
.gs-fade-enter-from .gs-panel,
.gs-fade-leave-to .gs-panel { transform: translateY(-10px) scale(0.985); }

@keyframes gs-spin { to { transform: rotate(360deg); } }

@media (max-width: 1024px) {
  .gs-mobile-launcher { display: inline-flex; }
}

@media (max-width: 640px) {
  .gs-backdrop { padding: 60px 8px calc(84px + env(safe-area-inset-bottom, 0px)); }
  .gs-panel { width: 100%; max-height: 100%; border-radius: 16px; }
  .gs-search-header { gap: 9px; padding: 13px 12px; }
  .gs-leading-icon { font-size: 20px; }
  .gs-input { font-size: 16px; }
  .gs-scope-bar { padding: 7px 14px; }
  .gs-results { padding: 8px; }
  .gs-result { gap: 10px; padding: 9px; }
  .gs-result-icon { width: 34px; height: 34px; }
  .gs-result-title { font-size: 13px; }
  .gs-quick-grid { grid-template-columns: 1fr; }
  .gs-footer { gap: 10px; padding: 9px 12px; }
  .gs-footer-shortcut { display: none; }
}

@media (prefers-reduced-motion: reduce) {
  .gs-spinner { animation: none; }
  .gs-fade-enter-active,
  .gs-fade-leave-active,
  .gs-fade-enter-active .gs-panel,
  .gs-fade-leave-active .gs-panel,
  .gs-result,
  .gs-quick-link,
  .gs-close { transition: none; }
}
</style>
