<template>
  <div class="admin-page">
    <header class="page-header">
      <h1>AI 助手配置</h1>
      <p>配置前台右下角「AI 智能助手」的模型接口、向量模型与检索范围（保存后热生效，无需重启容器）</p>
    </header>

    <!-- 运行状态卡片 -->
    <div class="card">
      <div class="card-header"><h3>运行状态</h3></div>
      <div class="card-body">
        <div class="status-badges">
          <span class="badge" :class="form.enabled ? 'badge-green' : 'badge-gray'">
            开关：{{ form.enabled ? '已开启' : '已关闭' }}
          </span>
          <span class="badge" :class="statusInfo.effectiveEnabled ? 'badge-green' : 'badge-orange'">
            实际服务：{{ statusInfo.effectiveEnabled ? '正常服务中' : '未生效（缺 API Key 或已关闭）' }}
          </span>
          <span class="badge badge-blue">
            向量索引：{{ statusInfo.vectorizedDocs || 0 }} / {{ statusInfo.indexedDocs || 0 }} 条{{ statusInfo.building ? '（构建中…）' : '' }}
          </span>
        </div>
        <p class="hint" style="margin-top:10px">
          当前向量模型：<code>{{ statusInfo.embedModel || form.embedModel }}</code> ·
          当前对话模型：<code>{{ statusInfo.chatModel || form.chatModel }}</code>
        </p>
        <div class="btn-row">
          <button type="button" class="btn btn-outline" :disabled="reindexing" @click="reindex">
            {{ reindexing ? '正在触发重建…' : '重建向量索引' }}
          </button>
          <button type="button" class="btn btn-outline" @click="refreshConfig">刷新状态</button>
        </div>
      </div>
    </div>

    <!-- 模型接口配置 -->
    <div class="card">
      <div class="card-header"><h3>模型接口与密钥</h3></div>
      <div class="card-body">
        <div class="fg">
          <label>助手总开关</label>
          <label class="switch-line">
            <input v-model="form.enabled" type="checkbox">
            <span>在站点前台显示「AI 智能助手」悬浮入口（关闭后接口与入口同时停用）</span>
          </label>
        </div>

        <div class="fg">
          <label>模型接口地址（Base URL）</label>
          <input v-model="form.baseUrl" placeholder="https://api.siliconflow.cn/v1">
          <small>
            支持硅基流动（<code>https://api.siliconflow.cn/v1</code>）或 AI Ping（<code>https://aiping.cn/api/v1</code>）。
            出于安全考虑仅放行这两个官方域名，修改接口地址后请确认所选模型在该平台可用。
          </small>
        </div>

        <div class="fg">
          <label>API Key</label>
          <div class="key-input-row">
            <input
              v-model="apiKeyInput"
              :type="showKey ? 'text' : 'password'"
              autocomplete="new-password"
              :placeholder="keyPlaceholder"
            >
            <button type="button" class="btn btn-outline" @click="showKey = !showKey">
              {{ showKey ? '隐藏' : '显示' }}
            </button>
          </div>
          <small>
            当前状态：{{ form.hasApiKey ? `已配置（${form.apiKeyMasked}，来源：${form.apiKeySource === 'database' ? '后台配置' : '环境变量'}）` : '未配置' }}。
            留空提交表示不修改现有 Key；Key 只保存在服务端数据库，不会下发给前台访客。
          </small>
          <div v-if="form.apiKeySource === 'database'" style="margin-top:6px">
            <button type="button" class="btn-link" :disabled="saving" @click="clearSavedKey">清除后台保存的 Key（回退到环境变量 Key）</button>
          </div>
        </div>

        <div class="grid-2">
          <div class="fg">
            <label>向量模型（Embedding）</label>
            <input v-model="form.embedModel" placeholder="BAAI/bge-m3">
            <small>用于把本站公开资料转成向量做语义检索。硅基流动推荐免费模型 <code>BAAI/bge-m3</code>。</small>
          </div>
          <div class="fg">
            <label>对话模型（Chat）</label>
            <input v-model="form.chatModel" placeholder="Qwen/Qwen2.5-7B-Instruct">
            <small>负责组织自然语言回答。硅基流动免费模型如 <code>Qwen/Qwen2.5-7B-Instruct</code>。</small>
          </div>
        </div>

        <div class="btn-row">
          <button type="button" class="btn btn-primary" :disabled="saving" @click="saveConfig()">
            {{ saving ? '保存中…' : '保存配置' }}
          </button>
          <button type="button" class="btn btn-outline" :disabled="testing" @click="testConnection">
            {{ testing ? '正在测试模型连通性…' : '测试连接' }}
          </button>
        </div>

        <div v-if="saveMessage" class="msg-box" :class="saveOk ? 'msg-ok' : 'msg-err'">{{ saveMessage }}</div>

        <div v-if="testResult" class="test-result">
          <div class="test-line">
            <span class="badge" :class="testResult.embed?.ok ? 'badge-green' : 'badge-red'">向量模型 {{ testResult.embed?.ok ? '正常' : '失败' }}</span>
            <span v-if="testResult.embed?.ok">{{ testResult.embed.model }}（{{ testResult.embed.dim }} 维，{{ testResult.embed.latencyMs }}ms）</span>
            <span v-else class="err-text">{{ testResult.embed?.error || '未测试' }}</span>
          </div>
          <div class="test-line">
            <span class="badge" :class="testResult.chat?.ok ? 'badge-green' : 'badge-red'">对话模型 {{ testResult.chat?.ok ? '正常' : '失败' }}</span>
            <span v-if="testResult.chat?.ok">{{ testResult.chat.model }} 回复「{{ testResult.chat.reply }}」（{{ testResult.chat.latencyMs }}ms）</span>
            <span v-else class="err-text">{{ testResult.chat?.error || '未测试' }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 检索范围与权限说明 -->
    <div class="card">
      <div class="card-header"><h3>检索范围与权限边界</h3></div>
      <div class="card-body">
        <div class="fg">
          <label>每次检索召回资料条数（5～20）</label>
          <input v-model.number="form.topK" type="number" min="5" max="20" step="1">
          <small>向量语义召回与关键词召回混合排序后，取前 N 条喂给对话模型。</small>
        </div>
        <div class="fg">
          <label class="switch-line">
            <input v-model="form.allowKeys" type="checkbox">
            <span>允许推荐「福利 Key」条目（仅服务商与可用模型等公开元数据）</span>
          </label>
          <small>无论开关与否，助手都不会在语料中读取或输出任何 Key 明文、哈希或加密值。</small>
        </div>
        <div class="security-note">
          <strong>权限隔离说明（SQL 层硬隔离）：</strong>助手语料只包含游客匿名可见的公开数据——
          管理员公开且文件夹未锁定的书签（与首页游客列表同一 SQL 口径）、管理员公开且未删除的提示词（与公开列表同一 SQL 口径）、
          已发布且未过期的 Token 通告、公开可见的福利 Key 白名单元数据。用户私有书签、私有提示词、待审/已下架内容在查询数据库时即被排除，模型上下文中根本不存在这些数据。
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ middleware: 'admin', layout: 'admin' })
useHead({ title: 'AI 助手配置' })

const authStore = useAuthStore()
const saving = ref(false)
const testing = ref(false)
const reindexing = ref(false)
const showKey = ref(false)
const apiKeyInput = ref('')
const saveMessage = ref('')
const saveOk = ref(true)
const testResult = ref<any>(null)

const form = reactive({
  enabled: true,
  baseUrl: 'https://api.siliconflow.cn/v1',
  embedModel: 'BAAI/bge-m3',
  chatModel: 'Qwen/Qwen2.5-7B-Instruct',
  allowKeys: true,
  topK: 10,
  hasApiKey: false,
  apiKeySource: 'none' as string,
  apiKeyMasked: '',
})

const statusInfo = reactive<Record<string, any>>({
  effectiveEnabled: false,
  vectorizedDocs: 0,
  indexedDocs: 0,
  building: false,
  embedModel: '',
  chatModel: '',
})

const keyPlaceholder = computed(() => {
  if (form.hasApiKey) return `已配置 ${form.apiKeyMasked}（留空则不修改）`
  return '请输入硅基流动或 AI Ping 的 API Key'
})

function getAuthHeaders(): Record<string, string> {
  return authStore.token && authStore.token !== 'cookie_auth'
    ? { Authorization: `Bearer ${authStore.token}` }
    : {}
}

function applyPayload(d: any) {
  form.enabled = !!d.enabled
  form.baseUrl = d.baseUrl || form.baseUrl
  form.embedModel = d.embedModel || form.embedModel
  form.chatModel = d.chatModel || form.chatModel
  form.allowKeys = !!d.allowKeys
  form.topK = d.topK || 10
  form.hasApiKey = !!d.hasApiKey
  form.apiKeySource = d.apiKeySource || 'none'
  form.apiKeyMasked = d.apiKeyMasked || ''
  if (d.status) Object.assign(statusInfo, d.status)
  statusInfo.effectiveEnabled = !!d.effectiveEnabled
}

async function refreshConfig() {
  try {
    const d = await $fetch<any>('/api/admin/assistant/config', { headers: getAuthHeaders() })
    applyPayload(d)
  } catch (err: any) {
    saveMessage.value = err?.data?.error || err?.message || '读取配置失败'
    saveOk.value = false
  }
}

async function saveConfig(opts?: { clearKey?: boolean }) {
  saving.value = true
  saveMessage.value = ''
  try {
    const payload: Record<string, any> = {
      enabled: form.enabled,
      baseUrl: form.baseUrl,
      embedModel: form.embedModel,
      chatModel: form.chatModel,
      allowKeys: form.allowKeys,
      topK: form.topK,
    }
    if (opts?.clearKey) payload.apiKey = '__CLEAR__'
    else if (apiKeyInput.value.trim()) payload.apiKey = apiKeyInput.value.trim()

    const d = await $fetch<any>('/api/admin/assistant/config', {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: payload,
    })
    applyPayload(d)
    apiKeyInput.value = ''
    saveOk.value = true
    saveMessage.value = '已保存并热生效！若更换了向量模型，后台正在自动刷新向量索引。'
  } catch (err: any) {
    saveOk.value = false
    saveMessage.value = err?.data?.error || err?.data?.message || err?.message || '保存失败'
  } finally {
    saving.value = false
  }
}

function clearSavedKey() {
  return saveConfig({ clearKey: true })
}

async function testConnection() {
  testing.value = true
  testResult.value = null
  try {
    const body: Record<string, any> = {
      baseUrl: form.baseUrl,
      embedModel: form.embedModel,
      chatModel: form.chatModel,
    }
    if (apiKeyInput.value.trim()) body.apiKey = apiKeyInput.value.trim()
    testResult.value = await $fetch<any>('/api/admin/assistant/test', {
      method: 'POST',
      headers: getAuthHeaders(),
      body,
    })
  } catch (err: any) {
    saveOk.value = false
    saveMessage.value = err?.data?.error || err?.message || '测试请求失败'
  } finally {
    testing.value = false
  }
}

async function reindex() {
  reindexing.value = true
  try {
    await $fetch<any>('/api/admin/assistant/test', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: { action: 'reindex' },
    })
    saveOk.value = true
    saveMessage.value = '已触发向量索引刷新，稍后点击下方「刷新状态」查看进度。'
  } finally {
    reindexing.value = false
  }
}

onMounted(refreshConfig)
</script>

<style scoped>
.status-badges { display: flex; flex-wrap: wrap; gap: 8px; }
.badge { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; }
.badge-green { background: #e6f6ee; color: #0d6e56; }
.badge-gray { background: #eef1f0; color: #5b6b64; }
.badge-orange { background: #fff3e0; color: #a35a00; }
.badge-blue { background: #e8f1fd; color: #1f5fbf; }
.badge-red { background: #fdeaea; color: #b42318; }
.btn-row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 14px; align-items: center; }
.switch-line { display: flex; align-items: center; gap: 8px; font-weight: 400; cursor: pointer; }
.switch-line input[type="checkbox"] { width: 16px; height: 16px; }
.key-input-row { display: flex; gap: 8px; }
.key-input-row input { flex: 1; }
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.btn-link { border: none; background: none; color: #b42318; font-size: 12px; cursor: pointer; padding: 0; text-decoration: underline; }
.msg-box { margin-top: 12px; padding: 10px 12px; border-radius: 8px; font-size: 13px; }
.msg-ok { background: #e6f6ee; color: #0d5c46; }
.msg-err { background: #fdeaea; color: #b42318; }
.test-result { margin-top: 12px; display: flex; flex-direction: column; gap: 8px; padding: 12px; background: #f8faf9; border-radius: 8px; border: 1px solid #e5ece9; }
.test-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13px; }
.err-text { color: #b42318; font-size: 12px; }
.security-note { margin-top: 14px; padding: 12px 14px; background: #f4f8f6; border-left: 3px solid #0d6e56; border-radius: 6px; font-size: 13px; line-height: 1.7; color: #2c443b; }
@media (max-width: 768px) {
  .grid-2 { grid-template-columns: 1fr; }
}
</style>
