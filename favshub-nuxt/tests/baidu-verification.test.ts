import { describe, expect, it } from 'vitest'
import { parseBaiduSiteVerification } from '../server/utils/baidu-verification'
import { SYSTEM_CONFIG_DEFAULTS, SYSTEM_ONLY_KEYS } from '../server/utils/constants'

describe('parseBaiduSiteVerification', () => {
  it('accepts a bare verification content value', () => {
    expect(parseBaiduSiteVerification('codeva-nKd4SZSZpI')).toBe('codeva-nKd4SZSZpI')
    expect(parseBaiduSiteVerification('  codeva-nKd4SZSZpI  ')).toBe('codeva-nKd4SZSZpI')
  })

  it('extracts content from the full Baidu meta tag in either attribute order', () => {
    expect(parseBaiduSiteVerification('<meta name="baidu-site-verification" content="codeva-nKd4SZSZpI" />'))
      .toBe('codeva-nKd4SZSZpI')
    expect(parseBaiduSiteVerification("<meta content='codeva-nKd4SZSZpI' name='baidu-site-verification'>"))
      .toBe('codeva-nKd4SZSZpI')
    expect(parseBaiduSiteVerification('<META CONTENT=codeva-nKd4SZSZpI NAME=baidu-site-verification>'))
      .toBe('codeva-nKd4SZSZpI')
  })

  it('returns empty for empty or invalid input', () => {
    expect(parseBaiduSiteVerification('')).toBe('')
    expect(parseBaiduSiteVerification(null)).toBe('')
    expect(parseBaiduSiteVerification('<script>alert(1)</script>')).toBe('')
    expect(parseBaiduSiteVerification('<meta name="other" content="codeva-nKd4SZSZpI" />')).toBe('')
    expect(parseBaiduSiteVerification('codeva-nKd4SZSZpI" onload="alert(1)')).toBe('')
    expect(parseBaiduSiteVerification('<meta name="baidu-site-verification" content="codeva-nKd4SZSZpI"><script>alert(1)</script>')).toBe('codeva-nKd4SZSZpI')
  })
})

describe('baiduSiteVerification system config', () => {
  it('is admin-writable and defaults to empty', () => {
    expect(SYSTEM_ONLY_KEYS).toContain('baiduSiteVerification')
    expect(SYSTEM_CONFIG_DEFAULTS.baiduSiteVerification).toBe('')
  })
})
