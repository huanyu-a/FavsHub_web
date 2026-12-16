/**
 * 百度站点验证内容解析。
 *
 * 后台允许管理员直接粘贴百度搜索资源平台给出的完整 meta 标签，或只填 content 值；
 * 全站 head 通过 <meta name="baidu-site-verification" content="..."> 输出，
 * 因此这里只提取可安全作为属性值的 content，不把原始 HTML 直接插入页面。
 */
const BAIDU_VERIFICATION_CONTENT_RE = /^[A-Za-z0-9_-]{1,128}$/

function extractContentFromMetaTag(tag: string): string | null {
  const nameMatch = tag.match(/\bname\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i)
  const name = (nameMatch?.[1] ?? nameMatch?.[2] ?? nameMatch?.[3] ?? '').trim().toLowerCase()
  if (name !== 'baidu-site-verification') return null

  const contentMatch = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i)
  return (contentMatch?.[1] ?? contentMatch?.[2] ?? contentMatch?.[3] ?? '').trim()
}

export function parseBaiduSiteVerification(input: unknown): string {
  const raw = String(input ?? '').trim()
  if (!raw) return ''

  let content = raw
  if (raw.includes('<')) {
    const tag = raw.match(/<meta\b[^>]*>/i)?.[0]
    if (!tag) return ''
    const extracted = extractContentFromMetaTag(tag)
    if (extracted === null) return ''
    content = extracted
  }

  return BAIDU_VERIFICATION_CONTENT_RE.test(content) ? content : ''
}
