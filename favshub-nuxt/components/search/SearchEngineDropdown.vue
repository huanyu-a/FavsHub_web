<template>
    <div v-if="visible" class="search-engine-dropdown" @mousedown.prevent>
      <div class="search-engine-options-container">
        <button
          v-for="engine in engines"
          :key="engine.id"
          type="button"
          class="search-engine-option"
          :title="engine.label || engine.name"
          @click="$emit('select', engine)"
        >
          <span class="search-engine-option-content">
            <img
              :src="engine.icon || '/images/placeholder-icon.svg'"
              class="search-engine-option-icon"
              :alt="engine.label || engine.name"
            >
            <span class="search-engine-option-label">{{ engine.label || engine.name }}</span>
          </span>
        </button>
        <button type="button" class="search-engine-option" title="管理搜索引擎" @click="$emit('manage')">
          <span class="search-engine-option-content">
            <span class="search-engine-option-icon" style="display:inline-flex;align-items:center;justify-content:center;color:var(--primary);">
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            </span>
            <span class="search-engine-option-label">管理</span>
          </span>
        </button>
      </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

interface Engine {
  id: number
  name: string
  label?: string
  url: string
  icon?: string | null
}

const props = defineProps<{
  engines: Engine[]
  visible: boolean
}>()

defineEmits<{
  select: [engine: Engine]
  manage: []
}>()
</script>

<style scoped>
/* 引擎网格：固定列宽，避免「百度移动」这类长标签被挤成竖排单字
   （全局 main-bundle.css 里是 repeat(6,1fr)，列宽由内容撑开 → 长标签换行）。
   这里用 auto-fill + minmax 让每格等宽并自适应容器宽度。 */
.search-engine-options-container {
  grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)) !important;
  gap: 10px;
  /* 高度自适应：面板（.gs-panel）是 overflow:hidden 的固定高度容器，
     下拉必须自己收住，否则超出部分会被裁掉（2026-12-08 实测）。
     60vh 上限 + 面板内留白，窄屏也不会顶到边。 */
  max-height: min(260px, 52vh);
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: thin;
  overscroll-behavior: contain;
}
.search-engine-option {
  min-width: 0;
}
.search-engine-option-label {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>

