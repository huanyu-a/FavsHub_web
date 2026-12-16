<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>

<script setup lang="ts">
// 放在 app.vue 而不是某个 layout：前台、登录页、管理后台使用不同 layout，
// 这里统一给所有正常页面的 SSR head 注入同一份站点验证 meta。
// 独立错误页不渲染 app.vue，在 error.vue 复用同一个 composable。
await useBaiduVerificationHead()
</script>
