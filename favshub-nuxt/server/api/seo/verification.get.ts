/**
 * GET /api/seo/verification — 全站 head 使用的站点验证内容（公开、不缓存）。
 *
 * 不走 /api/tdk 的 5 分钟缓存：后台保存验证码后，下一份 SSR HTML 必须立即带上 meta，
 * 否则管理员保存后立刻去百度点「验证」会抓到旧页面。
 */
import { getConfig } from '../../utils/config'
import { parseBaiduSiteVerification } from '../../utils/baidu-verification'

export default defineEventHandler(() => {
  return {
    content: parseBaiduSiteVerification(getConfig('baiduSiteVerification')),
  }
})
