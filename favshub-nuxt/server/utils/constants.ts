/**
 * 系统级配置字段名列表（仅管理员可写入 system_config 表）
 * 普通用户通过 /api/settings 写入时会被过滤掉这些字段
 */
export const SYSTEM_ONLY_KEYS = [
  // TDK
  'siteTitle', 'siteDescription', 'siteKeywords',
  'promptproTitle', 'promptproDescription', 'promptproKeywords',
  'collectionsTitle', 'collectionsDescription', 'collectionsKeywords',
  'title', 'description', 'keywords',
  // 搜索引擎验证：支持完整 Baidu meta 标签或仅 content 值，全站 head 自动输出
  'baiduSiteVerification',
  // System
  'allow_registration',
  // Backup
  'backup_enabled', 'backup_hour', 'backup_minute', 'backup_keep_copies',
  // Favicon
  'favicon_source_url', 'favicon_size', 'favicon_download_timeout', 'favicon_max_redirects',
  // Auth / Security
  'jwt_token_expiry', 'cookie_max_age',
  'rate_limit_login_max', 'rate_limit_login_window',
  'rate_limit_register_max', 'rate_limit_register_window',
  'min_password_length', 'trust_proxy',
  // Data limits
  'max_bookmarks_per_sync', 'bookmarks_query_limit',
  // Analytics
  'baidu_tongji_id', 'baidu_tongji_domains',
  // QQ Bot（官方 OpenAPI / OneBot 11 / NapCat）
  'qq_bot_enabled', 'qq_bot_group_id', 'qq_admin_qq',
  // QQ Bot 官方直连（OpenAPI）：AppID 与 AppSecret
  'qq_bot_appid', 'qq_bot_app_secret',
  // QQ Bot 出站传输：'official' = 官方 OpenAPI 直连（推荐）；'onebot' = 直连 OneBot HTTP API；'outbox' = 写 outbox 文件由宿主机拉取转 Hermes（hermes send）
  'qq_bot_transport', 'qq_outbox_path', 'qq_notify_max_per_hour', 'deal_verify_stale_days',
  // 通告事件流（对外订阅）：见 server/utils/deal-events.ts
  'deal_events_enabled', 'deal_changes_public', 'deal_feed_enabled',
  'deal_sub_enabled', 'deal_sub_per_ip_per_day',
  'deal_events_retention_days', 'deal_changes_max_limit',
  // 人机校验（Cloudflare Turnstile；密钥为空时视为未启用 —— 游客通道整体关闭，无降级）
  'turnstile_enabled', 'turnstile_site_key', 'turnstile_secret_key',
  'register_turnstile_enabled',
]

/**
 * 所有系统配置的默认值（key → 字符串值，存入 system_config 表）
 */
export const SYSTEM_CONFIG_DEFAULTS: Record<string, string> = {
  // TDK
  siteTitle: 'FavsHub-网址导航与智能书签管理工作台',
  siteDescription: 'FavsHub 智能网址导航工作台，一站式管理浏览器书签、工具导航与AI提示词。精选集市场涵盖各行各业常用网址导航合集，支持浏览器扩展多端同步、聚合搜索与自定义导航页。',
  siteKeywords: '网址导航,导航网站,工具导航,书签管理,浏览器书签同步,智能导航页,AI提示词,网站导航,FavsHub',
  promptproTitle: 'PromptPro-AI提示词管理与分享平台',
  promptproDescription: 'PromptPro 提示词管理系统，集中管理、分类整理、版本控制与分享AI提示词。支持ChatGPT、Claude、DeepSeek等主流模型，标签化管理让提示词随取随用。',
  promptproKeywords: 'PromptPro,提示词管理,AI提示词,ChatGPT提示词,Claude提示词,提示词模板,提示词分类,提示词分享',
  collectionsTitle: '网址导航精选集',
  collectionsDescription: 'FavsHub 网址导航精选集 — 从 AI 工具到设计资源、从开发框架到效率神器，按行业与场景分类整理，一键导入你的专属导航页。',
  collectionsKeywords: '网址导航,导航网站,工具导航,精选集,书签合集,网址合集,行业导航,网站导航合集,FavsHub',
  // 搜索引擎验证（留空则不输出验证 meta）
  baiduSiteVerification: '',
  // System
  allow_registration: 'true',
  // Backup
  backup_enabled: 'false',
  backup_hour: '3',
  backup_minute: '0',
  backup_keep_copies: '7',
  // Favicon
  // 默认源改为国内可达的通用 favicon 服务（Google 的 s2/favicons 国内被墙，会导致下载挂起超时）
  favicon_source_url: 'https://favicon.im/{domain}',
  favicon_size: '32',
  favicon_download_timeout: '10000',
  favicon_max_redirects: '3',
  // Auth / Security
  jwt_token_expiry: '7d',
  cookie_max_age: '604800',
  rate_limit_login_max: '20',
  rate_limit_login_window: '60000',
  rate_limit_register_max: '10',
  rate_limit_register_window: '60000',
  min_password_length: '8',
  trust_proxy: 'false',
  // Data limits
  max_bookmarks_per_sync: '20000',
  bookmarks_query_limit: '500',
  // QQ Bot（OneBot 11 / NapCat）
  // qq_bot_enabled：总开关，false 时入站 403、出站不发送
  // qq_bot_group_id：群通知目标。onebot 传输=群号；outbox 传输=Hermes 目标（qqbot:/dingtalk: 前缀的会话 id，
  //   多个用逗号分隔；官方 QQ 群需先在开放平台开通「主动消息」权限，否则发送失败进重试）
  // qq_admin_qq：主人提醒目标。onebot 传输=管理员 QQ 号（群消息尾 @）；outbox 传输=私聊 Hermes 目标（待审提醒直接 DM 主人）
  // qq_bot_transport：出站传输方式 'onebot'（默认，兼容 NapCat 直连）/ 'outbox'（写 spool 目录，宿主机 cron + hermes send 消费）
  // qq_outbox_path：outbox spool 目录（容器内路径，需为宿主机可见的挂载卷；空 = 回落 NUXT_QQ_OUTBOX_DIR；两者皆空 = outbox 传输不可用）
  // qq_notify_max_per_hour：出站通知配额（防止用户反复触发写路径把站点当刷屏放大器）。
  //   同一条提醒另有 10 分钟去重；机器人指令回复不占该配额。
  qq_notify_max_per_hour: '40',
  // deal_verify_stale_days：超过这么多天没人工核验 → 前台标「待复核」（只提示，不改可见性）
  deal_verify_stale_days: '30',
  qq_bot_enabled: 'false',
  qq_bot_group_id: '',
  qq_admin_qq: '',
  qq_bot_appid: '',
  qq_bot_app_secret: '',
  qq_bot_transport: 'official',
  qq_outbox_path: '',
  // 通告事件流：默认开（只读增量接口，无出站；关掉即回到「只有列表」的旧行为）
  deal_events_enabled: 'true',
  deal_changes_public: 'true',
  deal_feed_enabled: 'true',
  // 订阅账本：默认开（游客自助建订阅，凭 sub_token 拉个性化增量）
  deal_sub_enabled: 'true',
  deal_sub_per_ip_per_day: '3',
  deal_events_retention_days: '90',
  deal_changes_max_limit: '100',
  // 人机校验（Cloudflare Turnstile）
  // turnstile_enabled：总开关；site_key / secret_key 任一为空时强制视为关闭
  //   关闭（或密钥不全）时游客通道整体关闭 —— 游客无法提交通告/评测，不放行
  // turnstile_site_key：Cloudflare 后台挂件的「站点密钥」，会下发给前端
  // turnstile_secret_key：挂件的「密钥」，仅服务端使用，接口不回显
  turnstile_enabled: 'false',
  turnstile_site_key: '',
  turnstile_secret_key: '',
  // register_turnstile_enabled：注册通道是否也要过 Turnstile（默认开）。
  // 关闭后注册不再校验 —— 仅为站点主在「境内访客加载不出挂件」时留的退路，
  // 此时挡注册机器人要靠 allow_registration 关闭注册或 rate_limit_register_max。
  register_turnstile_enabled: 'true',
}
