/**
 * 为当前 SSR 页面注入百度站点验证 meta。
 *
 * app.vue 覆盖所有正常页面，error.vue 是 Nuxt 独立错误页（不渲染 app.vue），
 * 两处共用本 composable，保证包括 404/500 在内的每个页面都有同一份 head 输出。
 */
export async function useBaiduVerificationHead() {
  const verificationRequest = useFetch('/api/seo/verification', {
    server: true,
    lazy: false,
    key: 'site-seo-verification',
  })

  // useHead 必须在 await 之前同步调用：await 之后 Vue 的当前组件实例失效，
  // injectHead() 会拿不到当前页面的 head 上下文，SSR 就不会输出 meta。
  useHead({
    meta: computed(() => verificationRequest.data.value?.content
      ? [{ name: 'baidu-site-verification', content: verificationRequest.data.value.content }]
      : []),
  })

  await verificationRequest
}
