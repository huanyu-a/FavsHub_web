**最后更新：2026-12-14（第 47 次修订：1.0.126 后台「已下架」并入「已失效」—— 用户反馈「待核验」修好后发现下架条目在「全部」里看不到、误操作下架后找不回。根因是 `state='offline'` 不属于任何 lifecycle 档（队列要求 live、失效面板只认 deleted/invalid/expired），下架即失踪；生产当时积了 12 条这种不可达行。按用户要求**不单开「已下架」字段**，改为并入「判定失效」档显示，并让「撤销失效」同时把 state 拉回 published（否则只清 invalid_at 对下架行是空操作，误下架永远救不回）。**已发版 1.0.126 并部署**。部署中顺带发现并**已修复**一处既有数据损坏：`ai_audit_logs` 表两页 btree 损坏（至少回溯到 2026-12-08，详见下方专门一节），修复后 `integrity_check = ok`、备份链恢复正常，仅损失 100 行审计日志。）**

上一轮第 46 次修订：1.0.124 搜索引擎设置对齐 PC 端 —— ①「管理」按钮由「跳转 /admin/search-engines」改为**前端弹窗**（复用 PC 端 `SearchBar.vue` 的 `.engine-dialog-*` 全局样式与同一套焦点陷阱/Esc 关闭逻辑，勾选写回 `PUT /api/admin/search-engines/:id {is_default}`，非管理员守卫与失败回滚同 PC 端）；②引擎下拉只展示**后台勾选为默认的引擎**（`searchEngineStore.defaultEngines`，即 `is_default=1`），与 PC 端 `pages/index.vue` 的传参口径一致 —— 此前错误地展示了全量 29 个。CI 全绿 + 生产实测通过。）**

上一轮第 45 次修订：1.0.123 搜索体验五项 —— ①搜索引擎切换集成进搜索框（与 PC 端 `SearchBar` 同款：图标按钮嵌在输入框左侧，点击弹出引擎网格），移除原先独立的底部切换栏；②引擎显示改用 `label`（如「百度移动」）而非 `name` 字段名（如 `baidu_m`）；③浏览器历史与站内书签参与查询匹配（此前历史只在空查询时出现，一输入就消失；现在按 `chrome.history.search` 带 `text` 请求 + 站内书签本地匹配，并遵守设置的 `showHistorySuggestions`/`showBookmarkSuggestions` 开关）；④搜索结果、浏览器历史、书签建议全部显示真实 favicon（走同源 `/api/favicon?domain=` 代理，失败回退类型图标）；⑤修复引擎网格列宽不均导致「百度移动」竖排单字（`repeat(auto-fill, minmax(84px,1fr))` + 标签单行省略）。CI 全绿 + 生产实测通过。）**

上一轮第 44 次修订：1.0.122 前端七项反馈修复 —— ①侧边栏子分类真正可见（根因是全局扁平列表样式把树节点 li 压成 display:flex/overflow:hidden，子 ul 变 display:none；组件 scoped 显式声明 block/height:auto/overflow:visible）；②展开态 key 实际被写成占位符字面量导致旧数据一直生效，改用真实 key `favshub-sidebar-collapsed` 并清理全部遗留 key；③移动端首页横向溢出（`<main>` 作为 flex item 的 `min-width:auto` 被内容撑到 1200px，显式 `min-width:0`）；④弹窗层级改由 `useModalState` 响应式状态驱动（不再依赖外部 CSS 的 `?v=` 缓存），公告弹窗/全局搜索/移动端分类浮层打开时隐藏 `#floating-actions` 与 `#back-to-top-container`；⑤移动端引擎切换复用 PC 端 `SearchEngineDropdown` 组件（30 引擎网格 + 管理入口）；⑥顶部分类导航 scroll-spy 联动（IntersectionObserver + 几何判定 + document 捕获阶段滚动兜底）；⑦通告详情页补分类导航条。CI 全绿 + 生产逐项实测通过。）**

上一轮第 43 次修订：1.0.112 前端 UI 三项反馈修复 —— 顶部分类导航改 pill 胶囊 + 图标 + 激活高亮 + 两端渐隐（隐藏原生滚动条）；侧边栏子分类默认全展开（改用「收起集合」模型持久化，不再受书签异步加载截断）；右下角悬浮件合并到 `#floating-actions` 统一容器（公告 FAB 与移动端搜索按钮垂直堆叠，不再互相遮挡）；全局搜索补回搜索引擎切换（29 引擎下拉）与浏览器历史区块。期间修复两处真实回归：`allFolderIds` computed 提前求值 `folderTree` 导致 SSR 500（`Cannot access 'folderTree' before initialization`），以及 HTML 注释含 `--` 提前闭合导致模板错乱。CI 全绿 + 生产实测通过。）**

上一轮第 42 次修订：1.0.108 类型清零 + 运行时门禁 + 无障碍 —— 完整 `pnpm typecheck` 133→0 并转为阻断门禁；L3 限流 `Retry-After` 统一出口 + 28 项真实边界测试；favicon 失败 302 到站内通用 SVG（8 项断言）；Token 页 WCAG AA 配色/标题层级/唯一 main；25 套件 2362 断言。Node 24 Windows 兼容修复（`pathToFileURL` 包装 `await import`）。**）**

上一轮第 41 次修订：1.0.107 前端 UI、交互与同步安全优化 —— 11 主题暖白/Emerald 语义令牌、全局搜索、长列表状态恢复、后台与移动端归一化、扩展三向预览/执行上下文绑定。功能提交 `1e8e62b6a6916affcc85b02956c8d2729ae8dc78`，发布提交 `d3e06ec371e074d4e23351ef4632244bb498350a`。Nuxt quality `45829493005`、Extension quality `45828263357`、Docker Publish `45829530449` 全绿；23 套件 2326 断言及技能清单守卫通过。镜像 `sha256:053e4f8c46631c707a096c6091925e2b5c0c3e1a86d5f47fb01ff6b26c79311c`，label `version=1.0.107 / revision=d3e06ec371e074d4e23351ef4632244bb498350a` 核验后显式 pull 并 `up -d`。生产容器 healthy、RestartCount=0、`/api/health` database=connected、技能清单 `site_version=1.0.107`、首页 200 且 CSS `v=20261126b`。生产 Lighthouse Accessibility/SEO/Agentic=100，Best Practices=54（既有游客 401/第三方与弃用项）；性能 LCP=452ms、CLS=0.06；390×844 无页面横向滚动，Ctrl+K 对话框与输入聚焦通过。回滚锚点 `rollback-20261126-213204`（=1.0.106 镜像 `cbe74ddb0ac4`）；备份 `data/backups/favshub.db.pre-deploy-20261126-213204`（5,500,928B，integrity_check=ok）。完整 Nuxt typecheck 既有类型债仍为非阻断项。**）**

上一轮第 40 次修订：1.0.106 提示词前台隐藏空分类 —— 递归剔除 `prompt_count=0` 且无可见子分类的节点；自身为 0 但含非空子分类的父节点保留。游客分类从 13 个降到 2 个有内容分类，提示词 5 张不受影响。CI run `45741117356` 全绿，镜像 label 核验后部署，容器 healthy。**）**

上一轮第 39 次修订：1.0.105 热修 —— 1.0.104 密度工具条引入回归：工具条独立 `v-if` 后，分组网格仍写 `v-else-if`，导致有书签时网格分支被整条吞掉，生产首页 0 卡片。修为分组/扁平各自显式条件；本地 mock 2 卡实测通过，生产实测 **239 卡 / 25 分组**恢复。附带页脚小字对比度修复。CI run `45739173919` 全绿，镜像 label 1.0.105 核验后部署，容器 healthy、RestartCount=0。**）**

> 教训：在既有 `v-if / v-else-if / v-else` 链中间插入新的独立 `v-if`，会把后续 `else` 链的归属改写到新分支上。插入展示型工具条后必须逐态实测「有数据 / 空数据 / loading」三种渲染，不能只看空状态与构建通过。

上一轮第 38 次修订：前端 UI 全面改版 —— 11 套主题归一化（暖白默认 #F8F7F4）、语义令牌补齐、全局焦点/选区/减弱动画无障碍、紧凑页脚 + 公众号方形二维码（PC 128px/移动 140px）、书签网格舒适/紧凑密度切换（localStorage 持久化）、修复 isEmoji 误判 ASCII 数字导致 Remix 图标类名渲染为原文（4 处）、清除 legacy Ant Design 蓝 #1890ff 全部残留（bot/token-deals/guest-reviews）。后台 15 页 + PromptPro 全量浏览器走查通过。无服务端 API/数据库变更，无迁移。**已发版 1.0.104 并部署**：提交 `cab39bb3548bab5004436d5d5e77dea1671bda30`（含功能提交 `39b9826`），CI run `45735900371` 全绿（断言数与技能清单守卫均过），镜像 label `version=1.0.104` 核验后 `up -d`；回滚锚点 `rollback-20261126-092835`（=1.0.103 镜像 `185887eea2e9`）。部署后实测：`Up (healthy)`、`RestartCount=0`、`/api/health` ok、`/` 与 `/tokens` 200、`/skills/favshub-data-ops.json` 的 `site_version=1.0.104`、二维码 `/images/wechat-mp-qr-code.png` 200（77,927B）、CSS 缓存版本 `tokens?v=20261125e / themes?v=20261125d / main-bundle?v=20261125c`。**）**

### 1.0.126：后台「已下架」并入「已失效」（2026-12-14）

**现象**：用户报「已下架通告没有再全部列表显示出来，刚才误操作了一个已下架，找不到了」。
库里 `state='offline'` 已有 **12 条**，其中一条正是 2 分钟前误点的。

**根因**：`index.get.ts` 的 `lifecyclePreds()` 只有 `deleted / invalid / expired` 三个片段，
`live` 又只认 `pending/verified/published` —— **`state='offline'` 不落任何桶**。
审核队列（要求 live）看不到、已失效面板（要求另外三类）也看不到，
于是「点一下下架，条目当场消失，且没有任何界面能把它找回来」。
这个 bug 存在已久：每日自动备份从 **2026-12-08** 起就带着这些行，一直没人发现。

**改法**（按用户要求：不单开「已下架」字段，合并显示）：

- `lifecyclePreds.invalid` 改为 `(state='invalid' AND reason<>'expired' OR state='offline')`。
  **外层括号是必须的** —— 该片段既进 `OR` 链，也会被单独 `AND`，不加括号会把外层 AND 的归属改掉。
- `classify()` 把 offline 归 `invalid`，且**排在到期判定之前**：下架行若恰好也已到期，
  SQL 侧 expired 片段要求 `state='invalid'` 不会命中它，此处若先判 `expires_at` 就会各说一套。
- `counts` / `lifecycle_counts` 不再下发 `offline` 键；前端分档只剩「全部 / 已过期 / 判定失效 / 已删除」。
- **`restore_invalid` 必须同时把 state 从 offline 拉回 published**（走 `setDealState` 以保留 online 事件）。
  ⚠️ 这是本次最容易漏的一条：下架行本来就没有 `invalid_at`，旧逻辑会走到
  「无需撤销失效（该条目未失效）」然后**什么都不做** —— 合并后那条路径是唯一恢复入口，
  不改等于误下架的通告永远救不回来。

**取舍（未做）**：本次只合并**显示层**，`token_deals.state` 里仍是 `offline`（下架按钮照旧写它）。
若要把 state 值本身也并成 `invalid`，需要一次数据迁移 + 放开 `SETTABLE_STATES`，
影响作者自助下架与 `TERMINAL_STATES` 判定，属独立改动，未在本版夹带。

**验证**：`pnpm build` 通过；`admin-invalid-filters` **102/0**（新增反向守卫：
「判定失效档确认含下架行」「lifecycle_counts 不再下发 offline」「lifecycle=offline 退化为不筛而非空集」
「已下架+已到期归 invalid 而非 expired」）；`ts:check` 995 具名导入通过；
生产容器内实测合并口径已随包下发（服务端 chunk 含 `state = 'offline'` 与
`restoreOffline) setDealState(db, id, "published"`；前端 `label:"已下架"` 出现 0 次）。

### ✅ 已修复：`ai_audit_logs` 表 btree 损坏（2026-12-14 发现并修复）

部署 1.0.126 时给线上库做 `.backup` 后跑 `PRAGMA integrity_check`，报：

```
*** in database main ***
Tree 1400 page 1400: btreeInitPage() returns error code 11
Tree 1399 page 1399: btreeInitPage() returns error code 11
```

- **范围**：`dbstat` 显示两页均属 `ai_audit_logs`（`type=corrupted`）。其余 **40 张表
  `SELECT COUNT(*)` 全部正常**，`token_deals` / `bookmarks` 等业务表未受影响。
- **起点**：现存 7 份自动备份（2026-12-08 起）**全部**带同一损坏 → 至少 12-08 之前就已存在，
  期间站点持续正常服务（说明损坏稳定、未扩散）。
- **影响**：AI 通道审计日志的**部分读取**会报 `database disk image is malformed`；
  业务功能、页面、导出均正常。副作用是**每日自动备份在该表上一直是坏的**，
  即「可用的备份」并不完整。
- **实际修复过程**（用户确认「先备一份原库，再尝试抢救并重建该表」后执行）：
  1. **取证副本**：`data/backups/favshub.db.corrupt-ai_audit_logs-20261214-174915`（原样保留损坏现场，勿删）；
     另存可读审计数据文本 `ai_audit_logs-salvaged-20261214-174915.txt`（该文件在撞坏页处截断，仅供取证）。
  2. **精确定位坏区**：按 rowid 逐段探测，坏页只落在 `rowid ∈ (8900, 9000]`，**约 100 行**；
     其余 11886 行可读 —— 所以是「有损但可控」的修复，不是整表丢弃。
  3. **重建**：停容器 → 建 `ai_audit_logs_new` → 用**带上下界的小段**逐段 `INSERT SELECT`
     （单条 `WHERE rowid > 9000` 会让优化器扫全表并撞坏页，必须分段）→ `ALTER RENAME` 换表。
  4. **两个坑**：① `DROP TABLE` 旧表会被坏页挡住，改用 `writable_schema` 摘 schema 记录
     （须先 `.dbconfig defensive off`，否则报 `sqlite_master may not be modified`）；
     ② `ALTER RENAME` 会把旧表索引一起带走，而 `CREATE INDEX IF NOT EXISTS` 因同名**静默跳过** ——
     新表一度没有索引、且 schema 悬空。补建索引后 `integrity_check` 才转为 `ok`。
  5. `VACUUM` 清掉孤儿页 → **`integrity_check = ok`**、`foreign_key_check` 无违规，
     除审计表外所有表行数与修复前逐一相符；新备份 `favshub.db.post-repair-20261214180129` 复验 `ok`。
  - **代价**：`ai_audit_logs` 11986 → **11886** 行（丢那 100 行坏页）。业务数据零损失。
- **经验**：`CREATE INDEX IF NOT EXISTS` 在同名索引仍存在时静默跳过，
  在「换表」场景下会留下悬空索引 —— 换表后应先确认旧索引已随旧表一并消失，再建新索引。

### 1.0.104 附注（2026-11-26）
- 本版为纯展示层发版：前端组件/全局 CSS/主题默认值（`theme-init.ts` / `themeCookie.ts` / `settings.ts`），无 API、schema、鉴权变更；技能包清单 `site_version` 已重生成入库。
- 服务器 compose 不接受 `--remove-orphans`（unknown flag），重建用 `docker compose up -d`。
- 生产 SSR head 未出现明文 `<style>` 块（`features.inlineStyles:false` 保持），样式仍走 `public/css/*` + `?v=` 缓存链。

上一轮第 36 次修订：详情页首屏信息架构修正 —— 用户三条反馈「这俩板块太长了，应该放到详情页常见问题上方部分，不要放到首屏，首屏优先显示免费额度、接入信息、支持模型」「有效期之前不是转移到了 header 部分了么」「核实情况不是已经用背景水印替代了么」。首屏信息面板从「额度 / 领取条件 / 限制 / 有效期」四格收成**只剩免费额度**，「领取条件 / 限制」下移到 FAQ 上方，「核实情况」整块删除（核验状态本来就由中部圆形水印承担）。上一轮第 35 次修订：清掉门禁自身的三个尾巴（硬编码端口 / openssl 靶标依赖 / UI 接线层零测试）。**已发版 1.0.101 并部署**）**

## ✅ 当前状态：生产已跑 CI 构建的正规镜像 1.0.124（2026-12-08）

| 项 | 值 |
|---|---|
| **版本** | `1.0.124` |
| **来源提交** | `d8a165d` |
| **镜像 label** | `org.opencontainers.image.version=1.0.124` —— 部署前实测 label 一致后才 `up -d` |
| **CI run** | Docker Publish `47992190808`，`success` |
| **健康检查** | `docker ps` → `Up (healthy)`；`/api/health` → `{"status":"ok","database":"connected"}` |
| **回滚锚点** | 部署前 `docker tag` 打 `rollback-<ts>`；库备份 `data/backups/favshub.db.pre-deploy-<ts>` |
| **部署后校验** | ① 引擎下拉只显示 4 项（谷歌/必应/百度/ChatGPT）+「管理」，与后台 `is_default=1` 完全一致；② 点「管理」打开**前端弹窗**「搜索引擎设置」，URL 未跳转 `/admin`；③ 弹窗含 3 个分类（通用搜索/AI 搜索/社交媒体）、29 个引擎、4 个已勾选高亮；④ 非管理员勾选触发「仅管理员可修改搜索引擎默认状态」（本地未登录态实测） |

### 1.0.124 附注（2026-12-08）

- **「管理」改为前端弹窗**：`GlobalSearch.vue` 内新增 `#search-engines-dialog`，
  结构与 PC 端 `SearchBar.vue` 的搜索引擎设置弹窗**逐项一致**
  （同样的 `.engine-dialog-overlay/content/close/title/body/category/grid/item` 全局类，
  同样的分类常量 SEARCH/AI/SOCIAL，同样的勾选 → `PUT /api/admin/search-engines/:id {is_default}` → `fetchEngines()` 回写，
  同样的失败回滚 + `alert`，同样的非管理员守卫）。
  弹窗打开时 `showModal('global-search-engines')` 隐藏右下角悬浮件。
- **下拉引擎口径**：`engines` 改用
  `searchEngineStore.defaultEngines.length > 0 ? defaultEngines : engines`
  （与 `pages/index.vue` 给 PC 端搜索栏的传参完全相同）→ 只展示后台勾选的默认引擎。
  管理弹窗内用 `allEngines`（全量）按分类列出，与 PC 端一致。
- **本次为纯前端发版**：无 API / schema / 鉴权 / 同步协议变更。

### 1.0.122 附注（2026-11-27）

- **侧边栏子分类「不可见」的真正根因**：不是状态逻辑，而是**全局样式把树节点压扁**。
  `main-bundle.css` 的 `#categories-list` 段是按「扁平列表」写的（每个 li 只含一行），
  引入嵌套 `<ul>` 后这些规则让 `li.folder-tree-node` 变成 `display:flex; height:40px;
  overflow:hidden`，子 `<ul>` 被压成 `display:none` / 0 高度 —— 表现为
  「`aria-expanded=true` 但看不见子项」。修法：`FolderTreeItem.vue` 的 scoped 样式
  显式声明 `.folder-tree-node { display:block!important; height:auto!important;
  overflow:visible!important }` 与 `.folder-tree-children { display:block!important }`。
- **展开态 key 曾被写成占位符字面量**：1.0.109–1.0.113 期间
  `COLLAPSED_STORAGE_KEY` 的值是 `{{SECRET_...}}` 形态的**字面量字符串**（非脱敏显示），
  于是「换 key 让旧数据失效」从未生效，旧数据一直覆盖新逻辑。
  现改为真实 key `favshub-sidebar-collapsed`，并在 `LEGACY_STORAGE_KEYS` 里显式
  清理 4 个历史 key。
- **移动端首页横向溢出**：`<main>` 是 `.home-shell` 的 flex item，默认 `min-width:auto`
  会被子元素 min-content（顶部分类导航条、精选集 tabs）撑到 1200px。修法：
  `pages/index.vue` scoped 加 `.home-shell > main { min-width: 0 }`，
  并给 `.collection-tabs-container` / `.collection-tabs` 补 `min-width:0`。
  实测 `main` 由 1200px → 383px（视口 393）。
- **弹窗层级改用响应式状态**：新增 `composables/useModalState.ts`（Set 语义的
  `openModals` + `isAnyModalOpen`）。公告弹窗 / 全局搜索 / 移动端分类浮层打开时
  调用 `showModal(key)`，`#floating-actions` 与 `#back-to-top-container` 用
  `v-show` 隐藏。**不再用 CSS `body.modal-open` + 外部样式表** —— 外部 CSS 靠
  `?v=` 版本号刷新缓存，当天漏改版本号导致「CSS 已加载但匹配规则为空」，
  状态驱动不依赖缓存。
- **引擎切换复用 PC 端组件**：移除 `GlobalSearch.vue` 自造的引擎列表，
  改用 `SearchEngineDropdown.vue`（与 PC 端搜索栏同一组件、同一网格样式、
  同一「管理」入口 → `/admin/search-engines`）。
- **顶部分类导航 scroll-spy**：`BookmarkGrid.vue` 用 IntersectionObserver（root = 实际
  滚动容器 `<main>`）+ 几何判定（判定线取视口 1/3 处，取其上方最靠下的分组）+
  `document` 捕获阶段的滚动监听兜底（元素 scroll 不冒泡但可捕获）。
  书签异步加载 → 分组 DOM 后到，故按 `folderGroups.length` 变化重建 observer。
  点击导航时用 `suppressScrollSpyUntil` 抑制 900ms，避免平滑滚动中高亮跳动。
- **分组标题背景统一**：`.folder-group-title` 原为不透明 `var(--surface-raised)`，
  而容器 `.folder-group.flat-layout` 是 `color-mix(... 92%, transparent)` + `blur(10px)`，
  两者色差形成突兀色块（用户实测反馈）。已改为同样的 92% + blur。
- **通告详情页补分类导航**：`pages/tokens/[id].vue` 增加 `.deal-cat-nav`，
  数据源 `utils/deal-categories.ts` 的 `DEAL_CATEGORY_CARDS`（与 `/tokens` 列表页同源），
  当前通告所属分类自动高亮。
- **本次为纯前端发版**：无 API / schema / 鉴权 / 同步协议变更。


### 1.0.112 附注（2026-11-27）

- **侧边栏展开态模型变更**：由「记录展开的 ID」改为「记录**用户主动收起**的 ID」
  （`localStorage` key 换新，旧数据自动失效）。展开态 = 全部文件夹 ID 减去收起集合，
  因此书签异步加载导致 `allFolderIds` 暂时不全时也不会误收起；新增文件夹默认展开。
- **`#floating-actions` 统一容器**：新增 `public/css/floating-actions.css`（layout `useHead` 引入，
  带 `?v=` 缓存版本号）。公告 FAB（`SiteAnnouncement.vue`）与移动端搜索启动按钮
  （`GlobalSearch.vue`）均 Teleport 到该容器，垂直堆叠。
  组件自身 `<style scoped>` 的定位已从 `position:fixed` 改为 `position:relative`，
  避免 scoped 优先级压过容器。
- **两处真实回归（均已修复并有 CI/本地证据）**：
  ① `allFolderIds` computed 声明在 `folderTree` 之前，`watch` 立即求值时抛
  `Cannot access 'folderTree' before initialization` → SSR 首页 500 → 限流套件
  「写桶打满后 GET / 应仍 200」失败（本地 `third-batch-ratelimit.mjs` 115 项全过为证）；
  已把 `allFolderIds` 与其 `watch` 移到 `folderTree` 之后。
  ② Vue 模板 HTML 注释内不能出现连续 `--`，注释提前闭合导致模板结构错乱；
  改用 `v-if="false"` 而非注释包裹。
- **全局搜索补回的能力**：搜索引擎切换（29 个引擎下拉，`searchEngineStore`）与
  浏览器历史区块（依赖扩展 `data-favshub-ext="active"` 与 `searchHistory` 消息，
  无扩展时不渲染空区块 —— 与 `SearchBar.vue` 同一口径）。
- **本次为纯前端发版**：无 API / schema / 鉴权 / 同步协议变更。


### 1.0.103：后台「待核验」角标有数但列表为空（2026-11-19）

**现象**：`/admin/token-deals` 的「待核验」tab 角标显示 **78**，点进去却 **0 条**，
还配着空态文案「全部通告都核验过了，很干净」。

**根因**（读码 + 生产库双向取证，不是猜测）：2026-11-04 把 `token_deals.state` 从单一
`approved` 拆成 `verified` / `published` 两档后，页面 `switchVerifyStale()` **仍发旧值
`status=approved`**，服务端无白名单、原样拼进 SQL → `WHERE d.state='approved'`。
而生产库里 `state='approved'` 的行数**恰好是 0**（实测），于是恒为空集；
角标走的是另一条正确的计数（`state='published'` + 核验时间超阈值）→ **78**。
两侧口径不同源，就是「角标有数、列表空白」的全部成因。

**改法两处**（同一件事的两侧，改一处必须改另一处）：

- `pages/admin/token-deals.vue`：`switchVerifyStale()` 的 `status.value` 由 `'approved'` → **`'published'`**；
- `server/api/admin/token-deals/index.get.ts`：`status` 过 `DEAL_STATES` 白名单，
  白名单外**退化为 `all`** —— 与本文件既有约定一致（拼错参数应当看到全部数据，
  而不是一个空面板让人去猜）。这层是**纵深防御**：即便日后又有调用方发废弃值，也不会再静默空表。
- 顺带补齐 `tabTitle` / `emptyText` 两张表缺失的 `verified` / `published` 键
  —— 拆档后「已审核 / 已发布」两个 tab 的标题与空态文案一直是 `undefined`（渲染成空白），同一波漏改。

**验证**：

- 本地真实服务 + 真实 SQLite 造数实测：旧值 `state='approved'` → **0 行**；
  新口径 `status=published&verify=stale` → **12 条 == 角标 12**。其余 tab 回归正常，
  且 `state=verified` 的样本**没有**混进待核验（证明 `state='published'` 这层过滤是真生效的）。
- 门禁：`admin-invalid-filters` **98/0**（含「待核验筛选未破坏」）、`admin-filter-wiring` **46/0**、
  `admin-filter-params` 等价复算 **12/0**（③ 参数名逐字对齐 + `query.status` / `query.verify` 读取处）。
- 部署后：容器内产物 grep 到 `R.value="published",j.value="stale"`，`value="approved"` 0 次。

**一处环境坑**（记下来免得重查）：`admin-filter-params.mjs` / `admin-filter-wiring.mjs` 在
**Windows 上跑不起来** —— 它们 `await import(join(ROOT, '*.ts'))` 得到 `D:\...`，
Node 的 ESM loader 只认 `file/data/node` 协议，报 `ERR_UNSUPPORTED_ESM_URL_SCHEME: Received protocol 'd:'`。
这是脚本自身的加载限制（CI 是 ubuntu，不受影响），**不是被测代码的问题**；
本机验证时把该导入换成 `pathToFileURL(...).href` 即可，断言逻辑一字未改。
同理，`ai-api-gate` 在本机 **82 通过 / 6 失败**（`ai-read` 退出码 1、`ai-write` 0 项断言），
已用 `git stash` 在**未含本次改动**的基线上复跑，失败项**逐条一致** → 属既有环境问题，与本次无关。

### 1.0.102：置顶位每页热度前 3（2026-11-16）

**需求**：「每个页面的置顶都改为热度最高的 3 个置顶，`/tokens` 频道首页同样展示为 3 个」。

**改前的问题**：`token_deals.pinned` 是个**开关** —— 管理员点一次就永远置顶。
线上 8 条同时置顶，前台 `ORDER BY d.pinned DESC` 把它们整堆顶在最前。
置顶位本该是稀缺资源，全都置顶等于没有置顶，真正的热门条目被挤到看不见的位置。

**改后**：

- **候选池不变**：仍只认 `pinned = 1` 的条目，置顶按钮继续有效，
  只是它现在表示「入选候选池」而非「自动顶到最前」。
- **热度** = 投票净分 `vote_up - vote_down`，与站点现有 `sort=hot` **同一表达式**
  （口径若分家，同一条目会在「最热」里第 3、在置顶位里第 8，用户看到自相矛盾的排名）。
- **每页只留 3 个**，排名在**当前查询范围内**算：分类页带 `category` 筛选 → 该分类前 3；
  `/tokens` 首页不带筛选 → 全站前 3；候选不足 3 个时有多少显示多少。
  其余候选落回普通排序。

**两个实现判断**（都写进了 `server/utils/pinned-rank.ts` 的注释）：

1. **刻意不按 category 分区**（不用 `PARTITION BY`）。分区会让首页变成「每分类各 3 个」——
   线上 4 个分类、8 个候选 → 首页出现 6 个置顶，与「首页展示 3 个」直接冲突。
   排名范围 = 用户筛选范围，这个语义才与页面自洽。
2. **置顶组内不强制按热度排**。「热度最高的 3 个」说的是**哪 3 条入选**，不是显示顺序；
   强制按 rank 排会让「评分」「最新」按钮对这 3 条失效。故：**入选按热度，组内按用户选的 sort**。

**下发字段 `pinned` 改为「实际占位」**：卡片靠 `pinned=1` 画图钉。若候选池第 4~N 名仍下发 1，
它们会散在列表中间却带着图钉，看起来像置顶失效。故公开列表与 AI 通道都把 `pinned`
换算成「是否真的占住置顶位」，并剔除内部字段 `pinned_rank`。
**管理端读库原值**，管理员仍能看到完整候选池。

**实现**：新增 `server/utils/pinned-rank.ts`。用窗口函数 `ROW_NUMBER` 让
「排名 + 排序 + 分页」在**同一条 SQL** 内完成 —— 若先查出来在内存里排，第 2 页会重新从 1 开始数，
置顶位会在第 2 页又冒出来一遍。
⚠️ 排名 CTE 复用 `whereClause`，占位符出现**两次**，`params` 必须**传两遍**；
只传一遍不报错，而是参数整体错位、筛选莫名失效（变异测试已钉住）。

**验证**：

- 沙盒真实 SQLite **22 项断言**全通过，含变异测试（参数改单传立刻 `RangeError`，证明测试有效）。
- 真实端点（生产构建 + 生产数据）实测：首页（7 个 published 候选）→ 置顶 3；
  `/tokens/api`（token 4 候选）→ 3；`/tokens/server`（cloud 1 候选）→ 1；
  `/tokens/client`（client 2 候选，其中 `码道CodeArts` 为 `invalid` 被正确排除）→ 2；
  `/tokens/domain`（无候选）→ 0。前端 `pin-mark` 计数与 API 逐页一致，落选候选不再画图钉。
- 回归：`api-public-surface` 261、`state-machine` 107、`admin-auth-guard` 221、
  `deal-subscriptions` 53、`public-secret-scan` 23、`category-source-check` 86、
  `cache-privacy-check` 15 —— 全部通过。
  冒烟测试 34 通过 / 1 失败，那 1 项「含作者信息 `username=undefined`」是**改动前就存在**的
  （接口下发 `nickname`，测试断言 `username`），与本次无关。

**部署踩到的两处假警报**（都不是回归，记下来免得下次重查）：

- `cache-privacy-check` 首轮 5 项失败、`state-machine` 3 项失败，全部因为本地 `.output`
  还是 4 天前的旧构建 —— 这些脚本跑的是生产产物而非 dev server，**改完代码要先 `pnpm build`**。
- `full-deal-row-audit` 报「错误 8」，是**我自己连续跑多轮全量**触发的限流抖动
  （正是脚本注释里记的 2026-11-04 现象）；静置 20 秒后单跑 87 条全绿、错误 0。

### 1.0.101：详情页首屏瘦身（2026-11-12）

**事实**：详情页首屏原先是「额度 / 领取条件 / 限制 / 有效期」四格信息面板，紧接着又是一块
「核实情况」（状态 chip + 核实日期 + 核实范围 + 提示 + 备注）。用户看截图后连提三条：

1. 「这俩板块太长了，应该放到详情页常见问题上方部分，不要放到首屏，首屏优先显示免费额度、
   接入信息、支持模型」—— 属实。`limits` 是成段文字（线上 17/86 条带它，最长 394 字），
   四格面板把「接入信息 / 支持模型」挤到了折叠线以下；
2. 「有效期之前不是转移到了 header 部分了么」—— 属实。header 的 `.tdd-meta` 早就显示
   「9 天后到期 / 永久有效」，面板里那一格是重复的第二处；
3. 「核实情况不是已经用背景水印替代了么」—— 也属实。中部圆形水印本来就在说
   「已核验 / 待核验 + 核验时点」，正文又整块重复了一遍。

**改法**（只动展示层，服务端契约与数据**零改动**）：

- 首屏面板 `.tdd-spec` 收成单格，由新 `quotaCell` 驱动；`quota` 为空时整块不渲染；
- 「有效期」那格删除（`validityText` 计算属性随之移除）；
- 「领取条件 / 限制」移到 **FAQ 上方**新块 `.tdd-conditions`（`conditionCells` 驱动），
  沿用 2026-11-04 的三态规则：两块 / 合并成一块跨满整行「限制与领取条件」/ 实名兜底
  —— 既不出现空白块，也不会两块显示同一段文本。用**独立网格**（260px 下限）而非复用
  `.tdd-facts`：这里是成段富文本，需要更宽的列宽，共用网格会让两处断点互相牵制；
- 「核实情况」整块删除：模板 + `verifyBlock` 计算属性 + 63 行 `.verify-*` 样式。
  ⚠️ `verify_scope` **仍随详情接口下发**（后台与 AI 通道照旧可用），只是不再在正文渲染。

**验证（三路）**：

1. `pnpm build` 通过；`ts:check` 通过（308 个 .ts、965 个具名导入）；
2. `third-batch-detail.mjs`：**267 项断言 0 失败**（本次 +15）。新增断言覆盖
   「首屏面板不含有效期 / 领取条件 / 限制」「条件区位于 FAQ 之前且不在首屏」「正文无核实情况」
   「手机上两处都降单列」「`.verify-*` 无残留规则」；并新造一条**只填 `limits`** 的样本，
   专门覆盖导入数据 123/138 的真实合并态（`requirements` 为空是正常状态，不是数据缺失）；
3. **真实浏览器**（Edge 1912px + 窄屏，本地实例 DOM 取证）：正文顺序实测为
   `免费额度 → 接入信息 → 支持模型 → 备注 → 领取条件与限制 → 常见问题`；首屏面板文本仅
   「免费额度」；`.tdd-verify` 元素 0 个；合并态宽 746px 正好占满整行；header 仍显示
   「永久有效 / 天后到期」。

**部署后复验**（线上真实数据，`deal_1793411713229_p1l6u1`，`limits` 394 字）：

- 首屏面板文本 = 「免费额度 注册14+拉新14/人」，**不含**有效期 / 领取条件 / 限制；
- header 元信息 = 「国内直连 · 社区转发 · 9 天后到期」；
- 正文 `核实情况` 出现 0 次、`.tdd-verify` 出现 0 次；
- 位置索引：接入信息@659 → 支持模型@1417 → **条件区@3717** → 常见问题@5210
  （条件区在 FAQ 之前，且已不在首屏）；该条同时有 `requirements` 与 `limits` 且不同，
  正确渲染为「领取条件」+「限制」两块。

### 1.0.99：筛选条挪到「全部」等队列 tab（2026-11-09）

**事实**：筛选条原先**只挂在「已失效」这一个 tab**上。而管理员最常待的是
「全部 / 待审核 / 已发布 / 已驳回」这些队列 tab —— 在那里反而**只能用关键词搜**，
分类 / 品级 / 地区 / 来源 / 发布者全得靠肉眼翻。用户指出后确认属实。

**改法**：把参数构造抽成单一真源 `utils/admin-deal-filters.ts`（一张字段表，
参数构造与「重置是否可点」都从它派生），队列侧与失效面板侧共用；筛选条接到队列侧。
`invalid_reason` 在字段表里标了 `invalidOnly`，**队列侧不发**这个参数
（队列里没有「失效原因」这个概念，服务端也只在 `view=invalid` 时应用它 —— 两边语义一致）。

两处**刻意不做**的事（写进代码注释，算决定不算遗漏）：
- **tab 徽标数字仍是全局计数**，不随筛选变化。那些数字是「切换状态的入口」，
  不是「点进去会看到多少条」；若改成吃筛选，徽标就不能用来导航了。
  这与本页既有的关键词搜索行为一致（搜索同样不影响徽标）。
- **「重置」不动 `verifyFilter`** —— 那对应 tab 栏的「待核验」，是一次导航；
  点「重置」被弹到另一个 tab 反而莫名其妙。

顺带修掉一处既有小毛病：队列的 `search` 原先没 `trim()`，全空格会发成 `search=%20%20`，
命中 0 条却看不出原因。

**验证（真实浏览器 + 线上产物，两路）**：

1. **本地实例**（`--headless=new` + CDP，自建临时库播种 16 行，逐项 DOM 取证）：
   - 「全部」tab 出现筛选条：5 个下拉 + 关键词 + 重置 + 共 N 条；
   - 选 `分类=cloud`：**26 → 4 条**，行全是 `供货商-cloud-*`，重置按钮转为可点；
   - **网络日志**佐证参数确实到了后端：`?status=all&page=1&limit=20` → `…&category=cloud`（200）；
   - 组合 `分类=cloud` + `发布者=游客` → **1 条** `供货商-cloud-上品-global`，与种子算术一致；
   - 点「重置」→ 回到 26 条、下拉全空、按钮重新置灰；
   - 「已失效」tab 原有三档 chip + 6 个下拉（含失效原因）**未受影响**；「修改建议」tab **无**筛选条。
2. **线上产物**（不依赖登录）：扫遍公开页面引用的 chunk 后定位到管理页 chunk
   `BX5XCJVE.js`，四个新标记（`清除本行筛选条件` / `没有符合当前筛选条件的通告` /
   `按发布者类型筛选` / `按通告分类筛选`）**全部命中**，而旧的表头占位符
   `搜索服务商或标题...` **已为 0**。进一步把该 chunk 与本地**已浏览器验收**的同源构建对比：
   35081 字节全等、**31 处差异全部是「引用 chunk 的哈希文件名」**（把 `./XXXX.js`
   归一化后两份**逐字节相同**）—— 即线上跑的就是我验收过的那份代码。

**测试**：
- 新套件 `scripts/admin-filter-params.mjs`（**31 项**）单测参数层 —— 补掉独立审查上一轮
  指出的「UI 参数层零测试」。其核心是**前后端参数名漂移守卫**，两次自我修正都是
  **变异测试**才暴露的：① 第一版判据命中的是**文档注释里的反引号**（假绿）；
  ② 改用 `includes('query.source')` 后，变异「`source_tag` → `source`」被服务端真实存在的
  `query.source_tag` **前缀命中**而仍假绿 —— 加标识符边界后才真的会响。
- `admin-invalid-filters.mjs` 补队列侧逐维度验证（85 → **98 项**）；并把在架行的种子
  按维度**错开下标**（初版这些属性在所有在架行上是同一个值，队列一加筛选全是真空用例）。

### 1.0.100：清掉门禁自身的三个尾巴（端口 / openssl / UI 接线）（2026-11-09）

用户明确要求「不要给我留这些奇奇怪怪的问题，我只要结果」，于是把上一轮结尾列出的
三条「接受现状」**全部做掉**。它们都不是运行时功能，而是**门禁自身的可靠性**问题 ——
共同特征是：出问题时**报出来的错指向别处**，让人照着错误提示去改反而更糟。

**① 17 个套件的硬编码端口 → 运行时挑端口 + 冲突即换端口重试**

`assertion-count` 里 **17 个**套件把监听端口写死（3210 / 3211 / 3212 / 3218 / 3255 / 3257 /
3258 / 3261 / 3262 / 3264 / 3265 / 3266 / 3267 / 3269 / 3270 / 3272 及一个 mock 端口）。
本机只要有**残留实例**占着那个端口，新起的应用立刻 `EADDRINUSE` 死掉，而报出来的是
「断言数回归」或「文档数字不符」—— 指向的都不是真因（上一轮我就因此误判过一次）。
更隐蔽的是：先前那版 `pickFreePort()`（绑 `:0` → 拿号 → 立即释放）**自身有竞态**，
释放到应用真正 `listen` 之间可能被别的进程抢走。

新增 `scripts/lib/free-port.mjs`：`pickFreePort()` / `isPortConflictError(...evidence)` /
`startWithFreePort(start, { attempts, onRetry })`。判据**只认端口冲突的证据**
（`EADDRINUSE` / `address already in use` / Windows 同义文案 / 本仓库 `端口 N 仍被占用`），
其它错误**立刻抛出** —— 否则真正的故障会被重试拖成 5 倍超时、病因也被埋进重试日志。
配套单测 `scripts/lib/free-port.test.mjs`（**19 项**，含 4 条**反例**：ABI 不匹配 / 未就绪 /
`ECONNREFUSED` / `EACCES` 都必须**不**判为端口冲突）。

顺带修掉两处「不修则重试永远不会触发」的问题：就绪探测补 3s 超时（遇到「接受连接但
不回响应」的占位者，原来的 `fetch` 会**永挂**，30s / 40s 上限根本到不了）；
4 个套件补 early-exit 检测并把子进程 stderr 带进抛出的错误（端口冲突的证据只在 stderr 里）。

**竞态是真验过的，不是「应该没问题」**：后台真起一个进程占住端口 → 判据拿到真实 OS 错误
→ 换到内核新分配的端口并真的 `listen` 成功；再用真实套件的副本做端到端（注入「第一次
选到被占端口」），日志为 `↻ 第 1 次起应用失败（端口 34570 被占），换端口重试 → 42491`
→ `15 通过 / 0 失败`、exit 0。

另外把两处**恒真断言**（`护栏1 端口空闲`，判据是字面 `true` —— 等于没测）改成能证伪的
「答话的是我们自己起的进程」（依据：同一时刻一个端口只能被一个进程绑定；若是残留实例，
我们的子进程早就 `EADDRINUSE` 退出了）。变异验证：把子进程句柄置空 → 如实报红并打印
`pid=undefined exitCode=undefined`。

**② `ssrf-pin-check` 的 TLS 靶标不再依赖 `openssl`**

原先运行时用 `openssl` 现场签一张自签证书。当时的处理是「缺 openssl 就报红、拒绝静默跳过」
（那是对的），但留下一个更隐蔽的问题：**「没有 openssl 时那条分支到底对不对」在装了
openssl 的机器上永远没人验证**。现改为仓库内固定 fixture
（`scripts/fixtures/tls-pinned-test.{crt,key}.pem` + README），那条分支**被整个删掉**：
任何有 Node 的环境行为完全一致。自证：
`env -i PATH=/tmp/emptybin node scripts/ssrf-pin-check.mjs` → **18 通过 / 0 失败**。

同时补一条**证书过期即报红**的断言（读 `notAfter`）—— 否则 2036 年那天会以
「TLS 校验失败」的形式莫名报红，与要验的机制毫无关系。变异验证：换成 1 天期证书 →
`✗ 固定 TLS fixture 尚未过期 … notAfter=Nov 10 10:31:31 2026 GMT`。

**③ UI 接线层补上守卫（独立审查指出的「另一半」）**

上一轮只补了「参数构造」那一半。剩下这半截（控件 ↔ 状态 ↔ 参数 ↔ 白名单）有一类
**不报错、只静默失效**的坏法：`v-model="dealsCatgory"` 拼错一个字母，Vue 会把它当成一个
**新变量** —— 下拉照样能选、界面毫无异常，但它根本没进筛选状态，列表永远不动，
表现与「后端没实现这个筛选」一模一样。新增 `scripts/admin-filter-wiring.mjs`（**46 项**）
把四条链一起对账：

```
模板控件 ──v-model──▶ 脚本状态 ──▶ 该视图的 filterState ──▶ ADMIN_DEAL_FILTER_FIELDS
                                                                    │
                                                  服务端 query.<param> + pickEnum 白名单
```

并顺带清掉一处真隐患：**发布者白名单原本有三份副本** —— 服务端写在路由文件里的局部常量
`const ORIGIN_FILTERS`，加上模板**两处**手抄的 `<option value="guest">`。服务端将来加一档，
界面就筛不出来；界面改个词，`pickEnum` 认不出 → 降级成「不筛」，同样是静默。
现已收敛到 `utils/deal-fields.ts`（`ORIGIN_FILTERS` / `ORIGIN_OPTIONS`），服务端与两处下拉
共用同一张表；并加断言「筛选栏里不许再出现手写的非空 option」。
浏览器复验：两处「发布者」下拉仍渲染 全部 / 游客 / 注册用户，选「游客」→ **5 条**
（与种子算术一致）。

判据本身修过两次，都是**自己踩的坑**，已写进注释：① 模板里有嵌套 `<template v-if>`，
用 `indexOf('</template>')` 会把模板在第 237 行截断，「全部」卡片根本没进解析范围；
② 「修改建议」那张卡片用的是 `v-if` 而非 `v-else-if`，只匹配后者会漏掉它。
变异验证：`v-model` 拼错 → **两路独立断言**同时报红；把共享表 option 改回手写 →
`✗ 筛选栏里没有任何手写的非空 option … value="visitor"`。

**⑤ 为什么这一轮 bump 了 VERSION（改动本身没有用户可见效果）**

因为**只有 `favshub-nuxt/VERSION` 变更才会触发镜像工作流**。本轮改的是 CI 流水线本身
（新增两步），而「改过、但从未真正执行过的 CI 步骤」正是这个仓库反复踩过的坑 ——
此前好几个套件的注释里写着「早就写好了，但从不在 CI 里跑」。**跑一次是唯一的验证方式。**

`workflow_dispatch` 也能手动触发，但那会在**同一个 VERSION 上**重推 `1.0.99` 标签，
把「1.0.99」这一个版本号变成两个不同 digest 的镜像 —— 本文件开头警告的正是这类混乱
（「GHCR 的 `latest` 可能落后于生产实际运行的镜像」），故选择升版而不是重推。

**④ 顺手给「N 个套件」也加上守卫**

`断言总计` 一直被 `--check` 守着，但**「N 个套件」从来没人守** —— 这次核对发现文档写 22、
实际 **23**。现按规范写法「共 N 个套件」纳入校验，且**找不到该句就报错**（而不是静默跳过：
那样这个数字漂了也不会有人知道）。历史叙述（「原先写『8 个套件 / 37 秒』」这类）刻意不匹配，
拿去和今天的实测比就是假红。

### 1.0.98 之后的门禁自身修正（2026-11-09，随 1.0.99 一并发版）

以下都是**门禁自己的缺陷**，不改任何运行时行为 —— 因此当时刻意**没有**为它们单独
bump `VERSION`、也没有单独重发镜像（那些修正最终随 1.0.99 这次功能性发版一并上线）。
结论以一次**独立只读审查**收尾（该审查逐条复核、自己做变异注入与端口占用复现、
全部按字节还原并校验 md5）；下面带 ⚠️ 的两处正是它推翻我原说法的地方。

**1. `ssrf-pin-check` 的 TLS 断言依赖公网 → 断言数抖动 + 覆盖静默消失**

原第 3 组连真实公网（`https://one.one.one.one/` 钉 `1.1.1.1`）。两个毛病：

- 断网/抖动时走 `else` 只打印 `⚠ https pin 未验证` 就过去了 → 实测连续三次跑，
  总数在 **2108 / 2107 / 2108** 之间浮动。而 `assertion-count --check` 会把它报成
  **「文档数字不符，请更新后再提交」**—— 照那个提示去改文档，恰好把真实覆盖丢掉。
- 判据是 `status < 500`，**只能证明「连上了」**。若有人把证书校验关掉
  （`rejectUnauthorized: false`），原测试**同样会通过** —— 而它自称防的就是
  「用一个漏洞换另一个漏洞」。

改为**本地自签证书靶标 + 正负两例**（当时是运行时 `openssl` 现生成；2026-11-09 已改为仓库内固定 fixture，见「1.0.100」一节，全程离线确定性）：
正例证明 pin 之下 SNI/主机名校验照常工作；**负例**（主机名与证书不符必须被拒）
才真正证明校验没被关掉。断言数 12 → 13，连跑五次稳定 13/0。
反向验证：把校验改成 `rejectUnauthorized: false` 后，正例仍绿、负例如实报红。

> ⚠️ **上面这句「反向验证」是我当时的过度声称，2026-11-09 被独立审查推翻。**
> 负例注入的是**本套件自己那份复刻件**（`pinnedRequest`），而该套件**不 import 生产代码**。
> 审查者改的是**生产源码** `server/api/token-deals/fetch-models.post.ts` 的 `requestOnce`，
> 结果套件 **13/0 全绿、毫无反应** —— 也就是说「关掉证书校验」这个回归在**真实出站路径**上
> 仍然无人守，我却把它写成已经被守住。
>
> 已补 3 条**源码漂移**断言（该文件的第 6 组本来就是干这个的，只是漏了这几项）：
> 禁 `rejectUnauthorized: false`、禁空 `servername`（会连带废掉 SNI 主机名校验）、
> 必须经 `lookup` 把已校验地址钉上。断言数 13 → **16**。
> 反向验证（这次是对的方向）：往生产源码注入 `rejectUnauthorized: false` →
> `✗ 真实源码未关闭证书校验`，退出码 1；源码按字节还原（md5 一致）。
>
> 教训：**「复刻测试」与「源码漂移断言」是两件事**。复刻只能证明「这个写法管用」，
> 证明不了「源码里真这么写」。凡是靠复刻验证的安全属性，都必须另有一条钉住真实源码。

**2. `assertion-count --check` 把「套件挂了」误报成「文档写错了」**

原实现无条件调 `checkDocs(total)`。于是某个套件起不来时，总数偏小，
它先打印「文档写的 2109，实测 2002 —— 请更新后再提交」。
实测踩过：本机一个临时实例占住 3266，`state-machine` 起不来，报的就是这条误导信息。

现在有套件未通过时**明确拒绝校验文档**，并说明「总数偏小是套件挂了，先修套件」。

**3. 套件端口硬编码 → 被占用时伪装成断言数回归**

`state-machine` 原硬编码 `3266`（注释称「独占端口」），假设「没别的东西用它」。
该假设不成立：任何残留进程都能占住它。现改为运行时绑 `:0` 让内核分配空闲端口。
反向验证：**故意占住 3266** 再跑，套件仍 **107/0 通过**。

**4. 后台「已失效」面板筛选：补上真正的回归保护（+83 项）**

筛选功能（分类/品质/地区/来源/发布者/失效原因/关键词 + 三档 chip 计数）此前只有一份
**活在 `/tmp` 的手工脚本**，且依赖本机 `data/favshub.db` 副本 —— CI 里没有那个库，
等于**上线后零回归保护**。

现收进仓库为 `scripts/admin-invalid-filters.mjs`（自建临时库 + 自播种 30 行，
覆盖每个筛选档位），并接入 `assertion-count` 与 CI。期望值**不来自后端**
（先取全量、客户端自己重算），否则就是「用实现验证实现」。

变异测试确认它不是假绿（三处注入均被精确捕获、退出码 1）：

| 注入的缺陷 | 套件反应 |
|---|---|
| `category` 筛选静默失效（接口仍 200） | `category=token（期望 6 条）— api=24/24`，5 项报红 |
| chip 计数忽略筛选（回到「chip 说 15、列表说 2」） | `origin=guest 下 deleted 分档计数 — 8 vs 4` 等 5 项报红 |
| `search` 不做 LIKE 转义（`%` 通配符注入） | `search=% 被当作字面量 — api=24 expect=1` |

另修一处**真空用例**：初版播种把 `category` 与 `region` 挂在同一个 `i % n` 循环上，
于是 `category=cloud` 恒为 `region=cn`，「cloud+global」组合永不为真 —— 测试自己报了出来。
现各维度用错开的循环下标，并新增「每个档位/组合都有命中（无真空用例）」断言。

**5. `second-batch-e2e` 里一条「判据与断言名相反」的假绿**

原断言名为「公网字面量走到了连接阶段（报错**不是**「地址格式」类护栏拦截）」，
判据却是 `/内网|不是 JSON|模型清单接口|无法连接|响应超时/` —— 而护栏拒绝时的文案正是
「**不允许访问内网地址**」，含「内网」。也就是说**护栏误拦公网地址时它照样通过**，
它检测不了自己名字里声称的那个回归。

收紧成「不许出现护栏文案」后**当场报红**，实测到的正是 `{"error":"不允许访问内网地址"}` ——
原因是本机 fake-ip DNS 下 `1.0.0.1` 会被重定向到 `one.one.one.one`，该主机名解析进
`198.18/15`（基准保留段）而被**正确地**拦下；而同一台机器另一时刻实测到的是「响应超时」。

结论：**本机无法稳定制造「公网字面量走到连接阶段」这个状态**，这条 e2e 断言证明不了那件事。
故改为只断言「未触发 5xx、给出可读的 400」，并在命中护栏文案时打印一行说明本次实际路径。
「公网地址不得被误判为内网」这条不变式由**确定性**的 `private-ip-check.mjs`（公网清单
`1.1.1.1`/`8.8.8.8` + 各内网段紧邻边界）守着，不依赖网络、不因 fake-ip 摇摆。

**6. 独立审查提出、随后修掉的四处（前四条由该审查逐条复核通过）**

| 审查发现 | 处置 |
|---|---|
| **[MAJOR]** `ssrf-pin-check` 的 TLS 负例只覆盖**复刻件**；往**生产源码**注入 `rejectUnauthorized: false` 后套件仍 13/0 绿 | 补 3 条源码漂移断言（13→**16**），注入后如实报红（见上文第 1 条） |
| **[MINOR]** `assertion-count.mjs` 的文档正则漏检本文件 `:13` 的「**断言总数**」表格行（恰恰是每轮最先被改的一处）；只改该处仍打印「✓ 一致」并 exit 0 | 加一条锚定表格竖线的正则；复现测试：改该处 → `✗ 1 处文档数字与实测不符`，exit 1 |
| **[MINOR]** 新套件「队列也吃 origin 参数」判据是 `[].every(...)` → **恒真**（队列播种行全为 `user_id=1`，`origin=guest` 返回空集） | 播种改为**留一行游客行**，并加三条非真空断言（guest/user 各自的精确集合 + 两档相加 == 队列总数）；反向验证：注入「guest 恒返回空」→ `api=0 expect=1` 报红 |
| **[NIT]** `second-batch-e2e` 那条断言的判据（6 条已知文案白名单）**比断言名更严**，护栏改一句文案就**假红** | 判据与名字对齐：只要求「非 5xx + 有可读错误文案」 |
| **[NIT]** `docker-publish.yml` 注释仍写「重跑一遍上面 **8 个套件**，实测 37 秒」（实际 20 个，实测 73 秒） | 改为当时的真实套件数与耗时，并去掉会过期的明细（该数字现已再次变动，故只保留「当时如此」这一史实） |
| **[NIT]** `ssrf-pin-check` 重写后留下死代码 `requireFromRoot` | 删除（连带未再使用的 `createRequire` 导入） |

审查者**自己跑过**的关键复现（可信度高，均按字节还原并校验 md5）：三次变异注入 `.output`
产物均被精确捕获且退出码 1（`api=24/24 expect=6`、`8 vs 4`、`api=24 expect=1`，与提交信息逐字吻合）；
占用 3266 后 `state-machine` 仍 107/0；`--check` 的「套件挂了先修套件」分支实测触发且**不再**
打印误导性的「文档写错了」；TLS 靶标连跑四次 13/0 且确认全程离线。

审查者**未能核实**的（如实记录）：CI 侧真跑（本提交未触发 workflow）、
openssl 缺失分支、以及 UI 层 —— `pages/admin/token-deals.vue:865-871` 拼 7 个筛选参数、
`:919` 取 `lifecycle_counts` 这层**至今没有任何测试**（当前静态比对无缺陷，但无回归保护）。

### 1.0.98：审核队列换「请求序号守卫」（2026-11-09）

`loadDeals()` 原先是 `loadingGuard`：**有请求在飞时后来的直接 return**。它挡住了竞态，
代价是更隐蔽的一种错 —— 新筛选条件被**静默丢弃**（分页按钮的 `:disabled` 只按页码边界判断、
不看 `loading`，请求在飞时仍可点；连点两次「下一页」则第二次 `loadDeals()` 被吞，
列表停在第 2 页而页码高亮已是 3。另注：本文件早版把成因写成「`watch(page)` 与手动改状态双触发」，
那是错的 —— 该页**没有** `watch(page)`，`grep watch` 只命中那条注释自身。
筛选条显示新值、数据是旧值，看起来像「筛选没生效」）。
改为与 `loadInvalid()` 同一口径：请求照发，只让**最新一次**的响应落地。

取证（真实浏览器 + 人为时延，非推演）：

| 探针 | 结果 |
|---|---|
| 连点两次「下一页」（各 +400ms 时延） | 页码 3、列表随之翻页 ✓（旧实现下第二次点击被吞） |
| 强制反序：`invalid_reason=votes` 前置 500ms、重置前置 60ms | 实测 **B@100ms 先到、A@523ms 后到**（反序成立），界面保持「共 15 条 / 15 行」✓ |
| 证明上面不是空转：单独取回那个迟到的 A 响应 | 它确实 `total=2` —— 无守卫时界面会变成「chip 与筛选条说全部 15、列表只有 2 行」 |

> 我第一版时延注入写错了（把 `sleep` 放在响应**之后**，等于没制造反序），
> 那次跑出的「守卫有效」是**空转结论**；改到请求**之前**并核对完成时刻后才算数。
> 第三处 `loadEdits()` 未动：它参数恒定（`limit=100`，仅切标签时调用），不存在「旧筛选覆盖新筛选」。

### 1.0.96 / 1.0.97：后台「已失效」面板筛选条（2026-11-09）

**功能**：后台「已失效」面板原先只有三档 chip（已过期 / 判定失效 / 已删除），无法在其中按
关键词或属性找条目。新增一排筛选控件（关键词 / 分类 / 品级 / 地区 / 来源 / 失效原因 / 发布者），
与三档 chip **正交叠加**。三个设计决定：① 枚举非法值退化为「不筛」而不是返回空列表；
② 新增 `lifecycle_counts` 让 chip 数字吃当前筛选（修掉「chip 说 15、列表说 2」）；
③ 面板关键词与审核队列的 `searchQuery` 解耦（此前在队列里搜过词再切到面板，列表会被悄悄筛掉）。

**CI 这轮抓到的问题（值一记）**：`1.0.96` 的 CI 在「第三批服务端」`exit 1` ——
`scripts/third-batch-server.mjs` 的模块改写表只覆盖 `deal-categories` / `deal-fields`，
而这次把失效原因标签表上提到 `utils/deal-invalid-reasons.ts` 后，`token-deals.ts` 多了一条
`../../utils/deal-invalid-reasons`，被夹具**自己留的兜底**（2026-11-05 那次同类事故后加的）
拦下并给出可操作提示。按提示补两行 → `1.0.97` 全绿。教训：`server/utils/*.ts` 里新增
一个向上跳目录的 import，除了 `ts:check`，还要过一遍改写表。

**部署后验证**：`post-deploy-verify.mjs` → 4 通过 / 1 失败；失败项是
`public-field-matrix`（15 通过 / 2 失败），**与本轮改动无关**，且本轮查明它是**探针自身的
假阳性**（不是线上泄露）—— 见下一节「更正」。
另做「重启不回退」：重启后再测分布与重启前完全一致，回填日志出现 2 次而结果不变，
人工档位 `offline=1` 未被改写 —— 幂等与守卫均成立。

### ⚠️ 更正：上一版我把它记成「线上泄露」，其实是**探针假阳性**（本轮查清）

1.0.97 部署后 `post-deploy-verify` 报 `public-field-matrix` 2 项失败，我当时的结论是
「`/tokens/keys` 泄露内部字段 `source_url`，先前就存在」。**那个结论是错的**，
错在没先看对外契约就按字段名定罪。本轮取证：

| 证据 | 结论 |
|---|---|
| `favshub-data-ops/SKILL.md` 的 `GET /api/token-keys` 18 字段白名单 | **明确包含 `source_url`** —— 它是对外契约字段，不是内部列 |
| `git log -S` 该端点字段清单 | 自 `42e302b`（1.0.15 上线）就在下发；`33939ca`（1.0.80）修的是**遮蔽值里的 key 形态串**，不是删字段 |
| 线上 29 行逐值 `containsKeyLike` | **0 行值含密钥形态**（真泄露会是这个形状） |
| Key 页可见文本 / 整页 HTML | 零命中密钥形态；`source_url` **确实被前端消费并渲染**（`components/tokens/TokenKeyCard.vue:372` 造 `safeSourceUrl`，`:104-106` 与 `:132-134` 两处渲染成 CTA 的 `href`）—— 这反过来证明它是必须在的契约字段：删掉会直接断归因链 |
| 语义 | `token_deals.source_url` = 情报来源留痕（公开侧永不下发）；`token_keys.source_url` = 原帖地址（对外归因）。**两张表的同名字段，语义相反** |

所以：自 `3379cf8`（1.0.72）把 `source_url` 列进 `INTERNAL_KEYS` 起，`token-keys` 端点与
Key 页这两档**恒为失败** —— 一条长期挂红的假断言，正在本文件自己警告过的
「训练人忽略脚本输出」那种坏味道。

**修法（`scripts/public-field-matrix.mjs`，纯测试改动，不发版）**：不是删字段、也不是加
全局 `allowKeys` —— 那两招会顺手把 `token_deals` 那条**真**探测器弄瞎（它防的正是
`...row` 展开全列重新漏出这一列）。改为**按端点豁免** `opts.publicFields`：

- 只有 `/api/token-keys` 与 `Key 页` 传它；`/api/token-deals` 那三档与列表页**照旧严格**；
- 豁免的只是「键名不得出现」；这些端点**仍逐值**查密钥形态，且**键缺席要报**
  「出口白名单被删？归因链会断」—— 双向都守住，不是单向放宽；
- 命中时打印**先脱敏再截窗**（`maskedPeek`），绝不把明文 Key 打进控制台/CI 日志；
- 判定函数直接 `import` 真源 `utils/key-redact.ts`（与 `category-source-check.mjs` 同法），
  避免「拦的规则」与「脱敏的规则」再次漂移 —— 那是 1.0.86 记过的同一类事故。

**反向验证**（只看到 18/0 不能证明没弄瞎，必须人为造一次泄露看它咬不咬）：
临时假服务端三种模式，跑**同一个探针** ——

| 模式 | 注入 | 探针反应 |
|---|---|---|
| `deals` | `/api/token-deals` 与 `/tokens` 页漏出 `source_url` | 4 档全部如实报红「泄露 source_url」✓ 没瞎 |
| `keys` | `token-keys` 的**公开** `source_url` 值里夹带 `sk-`+40 字符 | `Key 页` 与 `token-keys` 两档报红，预览为**脱敏后**的 `sk-aaa…aaaa` ✓ |
| `clean` | 与生产同形 | 0 泄露类失败 ✓ |

生产复跑：**18 通过 / 0 失败**（改前 15/2）。

> 顺带：我第一版修法把它做成**全局** `PUBLIC_FIELDS` 豁免，结果给 collections / prompts /
> tags 等 8 档凭空加了「缺公开字段」—— 又一轮自己造的假阳性。教训与 1.0.72 那条同源：
> **豁免必须钉在具体的端点上，不能按字段名全局生效。**


> ⚠️ 本块此前停更在 1.0.79，且**自相矛盾**（写着 1.0.79 却带着 1.0.87 的断言数）。
> 一个叫「部署状态」的文档写错运行版本和线上数据分布，比没有这个文档更危险 —— 已按实测值全部重写。
> 后续每轮发版都要同步本块（`assertion-count.mjs --check` 只校验断言数，校不到版本与数据分布）。

### 1.0.80 → 1.0.87 这一串改了什么

| 版本 | 内容 |
|---|---|
| `1.0.80` | **密钥脱敏**：福利 Key 列表/详情/SSR 三处出口遮蔽「密钥形态串」（实测 `source_title` 曾带出一把 51 字符明文 key） |
| `1.0.81` | **通告分类单一真源**：8 份手抄副本收敛，含 4 起历史事故（`client` / `domain` 各漏一处） |
| `1.0.82` | **品级·地区·来源单一真源**：修「同一通告在详情页与编辑框里地区文案不同」；**刻意不合并** `REAL_NAME_LABELS`（两侧语义不同，注释已记） |
| `1.0.83` | **存储型 XSS 修复**：书签 URL 由黑名单改白名单。旧实现 `startsWith('javascript:')` 拦不住 `java\tscript:` —— 浏览器解析 scheme 前会剥掉制表符/换行，实测可持久化并渲染 |
| `1.0.84` | **书签图标**：30 条生产坏值（`img/<32hex>.webp`，全部 404）改为回落 `/api/favicon` 代理 |
| `1.0.85` | `INVALID_REASONS` 收敛为单一真源；**并补上「用了但没导入」的静态检查** —— 本项目的 `ts:check` 与 `build` **都不查**服务端未定义标识符 |
| `1.0.86` | **密钥脱敏前缀补齐**：读侧比写侧闸门少 `AIza`(Google)/`ghp_`(GitHub)，即「闸门认得、脱敏不认」→ 明文下发；三份实现收敛为 `utils/key-redact.ts` |
| `1.0.87` | **福利 Key 复制端点可见性套件**：该端点全站唯一下发明文密钥却零覆盖；新套件 24 项，并修「404 文案不一致导致存在性泄露」与一段不可达的 24h 死代码 |
| `1.0.88` | **管理后台 API 鉴权面套件**（125 项）：`admin-guard` 中间件只管页面，79 个 `/api/admin` 端点各自为政；本套件从文件系统枚举端点逐个打，覆盖未登录/越权(IDOR)/提权，并核对库里确实没变。同时修门禁两个自身缺陷（见下节） |
| `1.0.89` | **普通用户白名单契约**（+96 项）：以**登录的普通用户**身份扫全部 79 个端点，要求 2xx 的**恰好**是一张逐个读过源码过滤条件的白名单（8 个），且响应里不得出现他人数据。此前那 23 个走 `getAuthRole` 的端点只能靠读源码相信 —— 现在「某端点日后被放宽到登录即可」会立刻报红 |
| `1.0.90` | **全站 API 公开面契约**（261 项）：224 个端点全部以未登录身份打一遍，2xx 的必须恰好是 26 个逐个读过源码的白名单项；另查 429/5xx/超时三类会污染结论的情形。顺带查证 `GET /api/settings` 的 `SENSITIVE_KEYS` 为空数组（潜伏项，生产无暴露，见下节） |
| `1.0.91` | 修 `second-batch-e2e.mjs` **失败路径漏清临时库**（成功路径有清、异常路径没清 —— 残留的 4 个库全部对应失败的那几次跑）；查清 `admin/prompts/:id/versions` 与 `admin/prompts/history` 都不让管理员看他人版本历史（需产品决策，未改） |
| `1.0.92` | **`GET /api/settings` 按值脱敏**（`scrubSecretValues`）：原先只有一张空的**名字**黑名单，等于不设防 —— 任何写进系统设置（`user_id=0`）的密钥形态值都会发给所有访客。**刻意不用名字模式匹配**：生产真实存在 `showPasswordsLink`（扩展 UI 开关），会被 `password` 模式误杀。新增 `public-secret-scan`（23 项）从整个公开面查泄露 |
| `1.0.93` | 游客订阅 `[token].get/patch/delete` 的限流键改用 `rateKeyForIp`（IPv6 → /64），与 `index.post` 对齐 —— 此前用原始地址，同一个人在 /64 内换个地址即可重置 60 次/小时的配额。新增 `deal-subscriptions`（53 项）：该链路是**游客可写 + 发放能力令牌**，此前零行为覆盖 |
| `1.0.94` | 新增 `head-injection`（41 项）：SSR head 注入契约。**本轮未发现漏洞** —— 实测管理员 TDK 与用户可控的通告标题/精选集名称在 `<title>` 与 meta 属性里都被正确转义；套件是回归护栏（转义由 unhead 这个依赖负责，升级可能改变行为） |
| `1.0.95` | 新增 `ai-api-gate`（270 项）：把 `ai-api-smoke-read/write` 这两个**孤儿套件**接进门禁与 CI —— 它们覆盖 30 个 `/api/ai/**` 与 `/api/mcp`，此前不在门禁、不在 CI、不在 package.json，**253 项断言从未执行过** |

### 1.0.76 → 1.0.79 这一串改了什么

| 版本 | 内容 |
|---|---|
| `1.0.76` | **状态收敛**：原 `status` / `deleted_at` / `invalid_at` / `invalid_reason` 四列合并为单列 `state`；新增 `verified`（已审核）档 |
| `1.0.77` | 新增**状态机专项套件** `state-machine.mjs`（107 项，独占端口 3266），并修它抓出的 3 处遗漏（后台统计卡片读旧键名恒为 0、`counts` 初始化缺新档位、stats 接口算了新值却没下发） |
| `1.0.78` | 修**两个线上级 bug**（见下节） |
| `1.0.79` | 技能包同步 `state` 模型；CI 新增技能清单漂移检查 |

### 🐞 1.0.88 修的两个「门禁自身」缺陷（比被测代码的 bug 更值得记）

**① 门禁容忍套件失败 —— 而「门禁 exit 0」是全项目唯一的绿灯信号**

`assertion-count.mjs` 记录了每个套件的 `exit code`，会打印 `⚠ exit N`，但**从不影响退出码**：
末尾只有 `return checkDocs(total)`（校验文档数字）和 ABI 不匹配才 `process.exit(1)`。
也就是说某个套件挂了，门禁照样绿 —— 唯一症状是「总数少了几项」，然后文档校验失败，
报出来的还是「文档数字不符」而不是「某某套件挂了」。**误导方向恰好相反。**

已修：任何套件 `exit !== 0` 或断言数无法解析，门禁即 `exit 1`，并打印该套件的
`✗` 行与失败明细（各套件明细格式不统一，按「✗ 行 → 缩进的 `- 原因` → 末尾非空行」三级取）。
**牙齿验过**：注入一条干净失败 → `✗ 1 个套件未通过：── private-ip-check（exit 1，只解析到 102 项）──`
＋ 该失败原文，退出码 1。

**② `ssrf-pin-check` 约 5% 假红（此前被我误判为「一次性网络抖动」）**

它有一条基于时限的断言：`elapsed < 3500`（硬定时器配 2000ms）。实测**复现 2/40**：

```
✗ 修法：硬定时器让慢速响应在配置时限内被掐断  实测 3615ms err=timeout
✗ 修法：硬定时器让慢速响应在配置时限内被掐断  实测 3665ms err=timeout
```

注意 `err=timeout` —— **硬定时器确实生效了（修复本身是好的）**，只是 `req.destroy()` 之后
错误事件的到达还受响应流影响，实测会落到 3.6s 左右，超过那个 3500 的魔数上界。

改判据为 `newWay.err === 'timeout' && newWay.elapsed < 5000`：
`err === 'timeout'` 才是真正的不变量（靶标每秒吐字节，空闲超时同为 2000ms 却永不触发，
所以这个 'timeout' 只可能来自硬定时器），上界对齐 6000ms 竞速预算才有意义。
**修复后连跑 60 次 0 异常**（修复前 2/40）；**且牙齿仍在** —— 抽掉硬定时器即
`实测 6002ms err=__still_running__` 报红。

> 教训：**门禁自身的缺陷比被测代码的 bug 更隐蔽** —— 前者会让人以为「绿灯 = 没问题」。
> 一条机器速度相关的魔数上界，代价是 5% 的随机红；而一个不设防的退出码，代价是
> 真的失败被当成通过。

### 🐞 1.0.91 修的一个「套件自身」缺陷：失败时残留临时库

`second-batch-e2e.mjs` 里清临时库的代码写在 `main()` 的**末尾**，而 `catch`（异常路径）只调了
`stopApp()`、**没有清库**。于是：

- 测试通过 → 清掉了
- **测试失败/抛异常 → 留下 `.db` + `-wal` + `-shm`**

最该清理的时候恰恰不清。`data/` 里有 4 个残留（`data/e2e-second-batch-*.db`），
时间戳 23:55 / 23:59 / 02:16 / 02:17 —— **全部对应门禁失败的那几次运行**，与该缺陷完全吻合。

修法：抽出模块级 `cleanupDb()`（`dbPath` 是 `main()` 内的局部变量，所以用模块级
`cleanupTargets` 记录待删文件），成功与异常两条路径都调。

**牙齿验证**：种一条必失败断言后跑 —— 退出码 1 且残留数不变（4 → 4）。
修复前该情形必然从 4 变 5。

> 教训：我最初把这个发现的原因说成「它是唯一不自清的套件」——**理由是错的**（它成功时会清）。
> 是看了残留文件的时间戳才发现真正原因是异常路径。**只看到「文件存在」就下结论，不算证据。**

### ✅ 已修（1.0.93）：游客订阅的读写限流键没做 IPv6 /64 聚合

`index.post` 一开始就用 `rateKeyForIp(ip)` 把 IPv6 收敛到 /64，注释也写明理由：
「否则换一个地址就能重置配额」。但 `[token].get/patch/delete` 三个端点用的是
**原始地址**（`getClientIP(event)`）—— 同一个 /64 内换地址就能重置 60 次/小时的配额。

影响有限（那个限流是防「拿 token 当探针刷 404」，而 token 是 256 bit 随机、本来就暴力不出来），
但它与同模块自己的注释自相矛盾，且方向是**更松**。改成与 `index.post` 一致。

**这一处最容易搞反方向**：把 IPv6 收敛到 /64 是**收紧**（同一个 /64 的人共享配额），
所以必须同时验证「不同的 /64 拿到独立配额」—— 否则「共享」也可能只是因为限流本来就是全局的，
那样断言就毫无意义。套件里这两条正反断言都在（30 + 30 + 第 61 次 → 429；换 /64 → 404）。

**牙齿验证**：把三处退回 `getClientIP(event)` 后 →

    ✗ 同 /64 第 61 次 → 429（累计配额共享，换地址不能重置） — status=404
    → 52 通过 / 1 失败

### 📋 同区段另一次「我的断言错了，产品是对的」

写总闸门断言时我原以为「闸门关闭时 4 个端点都该回『订阅功能未开放』」。
实测：只有 `POST` 回那句；3 个 token 端点仍回统一的「订阅不存在或已退订」。

**产品是对的**：对拿 token 探测的人不透露「功能是否开放」，
而且维持了本套件第 2 组那条更有价值的不变量 ——「不存在 / 过短 / 已退订」的 404 文案逐字节一致
（否则就成了一个「这个 token 存在吗」的探测器）。已按真实行为改正断言，并把这个分工写进注释。

### 🔍 查证（1.0.94，未发现漏洞）：SSR head 的注入面

`<head>` 里混着两类**不受信字符串**，任一处漏转义就是存储型 XSS：

| 来源 | 可控者 | 落点 |
|---|---|---|
| `siteTitle` / `siteDescription` / `siteKeywords` | 管理员（`system_config`） | `titleTemplate` + 一串 `meta[].content` |
| 通告 `title` / `provider`、精选集 `name` / `meta_title` / `meta_description` | **普通用户**（建通告/建精选集） | 详情页 `<title>`、`og:title`、`description` |

实测（临时库种入含 `" < > /` 的恶意载荷）**全部落点转义正确，0 处可破出**。
所以这一轮**没有修复**，产出的是一个回归护栏套件。

#### unhead 的转义是**按上下文分派**的（这是最值得记住的一点）

    escapeHtml(str)        // & < > " ' / 全部转义 —— 用于 <title> 内文（RCDATA 上下文）
    encodeAttribute(value) // **只转义 "**          —— 用于属性值

属性那一侧只转义双引号，看着「不全」，实际是**充分且最小**的：
按 HTML 规范，带引号的属性值里的 `<`、`>` 是惰性文本，分词器根本不会在那里起标签 ——
所以我实测看到的 `content="prov&quot;><script>alert(1)</script> …"` 里那个裸 `<script>`
**无害**。

由此得到一条必须钉住的**潜伏前提**：`encodeAttribute` 只转义双引号，
所以属性值**必须始终用双引号包裹**。一旦有人把值改成单引号或不加引号，这个转义就不够了。
套件里有一条断言用分词器统计每个属性的引号风格来守它。

#### 我在这一轮把判据写错了两次（都记下来）

1. **第一版用 `html.includes('<script>alert(1)</script>')` 判「未转义」→ 3 个假阳性。**
   「原始串是否出现」不是判据。正确判据是两条：元素文本上下文里不许有裸 `<`；
   `content="…"` 的捕获必须**容纳整个载荷**（若引号没被转义，捕获会在那里被截断）。

2. **改用正则数「真标签」→ 又把属性值里的 `<script>` 数成了标签。** 这正是第 1 条错因的翻版。
   于是写了一个**遵守引号状态的极小分词器**，并加了一条决定性判据：
   去掉真标签与 `<title>` 内文后剩下的文本里不许有载荷 —— 这一条能抓到注入的**裸 `<script>`**，
   而标签白名单抓不到它（head 里本来就有合法的 `<script type="application/json">`）。

3. 补「属性必须双引号」那条检查时，**我又用了正则**，于是 `content="width=device-width, initial-scale=1"`
   里的 `initial-scale=1` 被误判成「无引号属性」。改回分词器后又发现 `<link crossorigin>`
   是**布尔属性**（根本没有值），需要与「有值但无引号」区分开。

#### 判定器自带牙齿

写错的判定器会让所有断言永远绿。所以第 1 组先拿**已知安全**与**已知危险**的样本给判定器做自检
（8 项）：危险样本必须被抓出并指出是哪个标签/属性，安全样本必须放行。判定器坏了，第 1 组立刻红。

**端到端牙齿验证**：把构建产物里 unhead 的 `escapeHtml` 与 `encodeAttribute` 都改成恒等函数后 →

    ✗ 通告详情页 meta[description] 的捕获容纳了整个载荷（引号已转义） — 捕获="prov"
    ✗ 通告详情页 标签之外的文本里没有载荷残留 — 命中处="…})() alert(1) 的免费额度通告…"
    → 28 通过 / 13 失败

#### 另一个坑：空洞断言

种入的值**必须真的到达 head**，否则「没有破出」是全绿但毫无意义的。实测 `/tokens` 列表页
就是如此 —— 页面级 `useHead` 覆盖了 TDK，TDK 压根没进 head。所以每组都断言载荷确实到达，
且全局要求到达落点数 ≥ 5。这条控制在实测中当场如实报了「断言会空洞」。

### 🐞 1.0.95 修的「覆盖假象」：两个 AI 套件写好了，却从来没有被执行过

清点 `scripts/*.mjs` 与门禁/CI/`package.json` 的交叉引用时发现 **28 个脚本不在任何执行路径上**。
其中多数是数据工具/生成器（`seed-*`、`gen-*`、`copy-*icons`、`import-*`）—— 那没问题。
但有两个是**真正的测试套件**：

| 脚本 | 行数 | 覆盖 | 被谁跑过 |
|---|---|---|---|
| `ai-api-smoke-read.mjs` | 526 | 122 项 | 只被 write 套件当助手引用 |
| `ai-api-smoke-write.mjs` | 667 | 123 + 8 项 | **没有任何东西引用** |

它们覆盖 30 个 `/api/ai/**` 端点与 `/api/mcp`：令牌创建与展示安全、**通道隔离（PAT ≠ JWT 双向不承认）**、
scope 分级（read 令牌不可写/删）、MCP 的 `initialize`/`tools/list`/`tools/call` 与权限一致、
书签/文件夹/提示词/标签/通告的写删与跨用户隔离、`dry_run` 不落库、审计日志绝不记录请求体。

**它们是通过的**（实测 122 / 123 / 8 全绿）—— 但从来没有任何一次构建执行过它们。
这就是「有测试 ≠ 有保障」：`/api/ai/*` 一旦回归，门禁与 CI 都不会响。

#### 它们为什么没被接进去

它们是**黑盒烟测**（`process.argv[2]` 收 BASE），自己不启应用，还需要特定环境：
放开注册（`allow_registration=true`）、关掉注册人机校验（`register_turnstile_enabled=false`）、
`NUXT_ADMIN_USERS=smokeadmin`、`NUXT_TRUST_PROXY=true`。

更关键的是写套件有**两种互斥模式**，套件作者自己在注释里论证过：

- 常规模式（第 0~5、7 节）：每令牌打 40~90 个 AI 请求，必须**放宽** `FAVSHUB_RL_AI_*`
- `--limit` 模式（只跑第 6 节）：要验证「第 N+1 次才 429」，必须用**默认**配额

两者不能在同一进程里共存 → 新增编排器 `ai-api-gate.mjs`**分两次启服务**，把配方固化下来。

#### 编排器的六道护栏（其中第三条是关键）

1. 端口必须先空闲（3210）—— 否则测到残留实例
2. 每个阶段 PASS 必须 > 0 —— 空跑不算成功
3. **`--limit` 阶段不许出现「跳过限频压测」的 WARN**
4. read 阶段输出里必须真的出现过 `favs_ai_` 前缀 —— 证明 PAT 通道真被走过了
5. 输出里不许出现未捕获异常 / `ECONNREFUSED` —— 防「脚本崩了但 PASS=0 当成没事」
6. 临时库用完即删

#### 第 3 条为什么必须有（一次实测）

套件在配额被覆盖时会打 `[WARN] … 跳过限频压测` 而**不是**失败。我故意给会话B 也放宽了 AI 配额：

    · ai-write-limit      4 项  退出码 0        ← 套件自己：退出码 0，看起来是绿的
    ✗ --limit 阶段没有出现「跳过限频压测」的 WARN — 出现跳过 WARN
    → 265 通过 / 1 失败

**限流那一节（8 → 4 项）被静默跳过，而套件退出码仍是 0。** 只有这条护栏抓到了它 ——
否则「全绿」是空的，限流回归谁都发现不了。

#### 顺带记一个脚手架坑

第一次跑 read 套件时有 1 项失败：`notifications/* → status=429`。
那是**站点层限流**（默认读 600/分钟），烟测自己请求太多撞上的 —— 不是产品缺陷。
编排器给两个会话都放宽了站点层配额，AI 通道配额则分模式处理。

### 🔍 后台「提示词版本历史」的管理员可见性缺口（2026-11-05 查清，未改，需产品决策）

起因：`server/api/admin/prompts/[id]/versions.get.ts:25` 的归属校验是
`if (prompt.user_id !== auth.id)` —— **比它 5 个同类端点少了 `!isAdmin` 逃生口**
（`[id].delete.ts` / `[id].put.ts` / `prompt-folders/[id].delete.ts` /
`folders/[id].delete.ts` / `bookmarks/[id].delete.ts` 全都是 `if (!isAdmin && X.user_id !== auth.id)`）。

查下去发现实际情况比「一处不一致」更值得说：

| 端点 | 前端调用方 | 管理员能看到他人版本吗 |
|---|---|---|
| `/api/admin/prompts/:id/versions` | **无任何调用方**（死代码） | 否（403） |
| `/api/admin/prompts/history` | `pages/admin/prompts.vue:444` 的「历史记录」页 | **否** —— SQL 是无条件的 `WHERE p.user_id = ?`，连 `isAdmin` 都没用上 |

两个都不让管理员看他人版本历史，**而管理员能删改他人的提示词**。

- **不是安全洞**：两处都 fail-closed（更严），`history.get.ts` 的文件头也明写「所有用户仅返回自己的」。
- **是可见性 / 预期缺口**：后台页头写着「查看和管理所有用户的提示词、标签和文件夹」，
  但「历史记录」页只显示管理员自己的。
- 附带一个小 code smell：`history.get.ts:12` 解构了 `isAdmin` 却**从未使用**。

**没改。** 要不要让管理员浏览他人提示词的修订历史，是产品决策（涉及隐私预期），
不该由测试轮次顺手决定。改 `[id]/versions.get.ts` 那一处也只是让死代码与同类一致，无实际收益。

### ✅ 已修（1.0.92）：`GET /api/settings` 的敏感字段过滤曾是空表

**原缺陷**：`server/api/settings/index.get.ts` 的游客分支本意是「返回系统设置并过滤敏感字段」，
实现也真的遍历 `SENSITIVE_KEYS` 过滤 —— 但那张表是空数组，等于什么都没滤。
任何写进 `settings` 表 `user_id = 0` 的键值，都会原样发给匿名访客。

**生产当时无实际暴露**（已查证）：那行是 `{}`（长度 2），匿名请求返回空对象。
所以它是**潜伏**而非**泄露** —— 但**一旦有人在系统设置里存了密钥，就会立刻变成公开泄露，
且不会有任何东西提醒你**。1.0.92 用临时库实测确认了这点：种一个密钥形态的值进去，
匿名 `GET /api/settings` 原样吐出来。

#### 「显然的修法」是错的 —— 本节最该记住的一段

最直觉的修法是「名字里含 `password`/`secret`/`key` 就过滤」。**实测证明它会误杀**：
生产 settings 出现过的 27 个键里有一个叫 **`showPasswordsLink`** —— 那是扩展的
「显示密码链接」**UI 开关**，值是个布尔。按名字过滤会把它摘掉，破坏扩展同步。

真正安全的是**按值**判断（`scrubSecretValues`）：名字可以随便起，值的形态骗不了人；
`showPasswordsLink` 的值是 `true`，天然不会命中。

对现存数据是 no-op：27 个键的值全是布尔/短字符串，没有任何一个命中 `containsKeyLike`。
它只在真的有人写入密钥时起作用 —— 不会因为「防未来的事」弄坏现在的功能。

#### 另一处关键测量：遮蔽形态不匹配 `KEY_LIKE`

「按值扫」成立的前提是**遮蔽值不会被误判成密钥**。实测 `key_masked = "sk-probe…wxyz"`
**不**匹配 `KEY_LIKE`（`…` 不在 `[A-Za-z0-9_-]` 里，`sk-` 之后只有 6 个字符，不足 `{8,}`）。
否则按值扫会满屏误报、根本没法用。这条前提也写成了套件里的一条断言，
将来前缀规则若改动导致它失效，会当场报出来。

### 🔍 后台「提示词版本历史」的管理员可见性缺口（2026-11-05 查清，未改，需产品决策）

起因：`server/api/admin/prompts/[id]/versions.get.ts:25` 的归属校验是
`if (prompt.user_id !== auth.id)` —— **比它 5 个同类端点少了 `!isAdmin` 逃生口**
（`[id].delete.ts` / `[id].put.ts` / `prompt-folders/[id].delete.ts` /
`folders/[id].delete.ts` / `bookmarks/[id].delete.ts` 全都是 `if (!isAdmin && X.user_id !== auth.id)`）。

查下去发现实际情况比「一处不一致」更值得说：

| 端点 | 前端调用方 | 管理员能看到他人版本吗 |
|---|---|---|
| `/api/admin/prompts/:id/versions` | **无任何调用方**（死代码） | 否（403） |
| `/api/admin/prompts/history` | `pages/admin/prompts.vue:444` 的「历史记录」页 | **否** —— SQL 是无条件的 `WHERE p.user_id = ?`，连 `isAdmin` 都没用上 |

两个都不让管理员看他人版本历史，**而管理员能删改他人的提示词**。

- **不是安全洞**：两处都 fail-closed（更严），`history.get.ts` 的文件头也明写「所有用户仅返回自己的」。
- **是可见性 / 预期缺口**：后台页头写着「查看和管理所有用户的提示词、标签和文件夹」，
  但「历史记录」页只显示管理员自己的。
- 附带一个小 code smell：`history.get.ts:12` 解构了 `isAdmin` 却**从未使用**。

**没改。** 要不要让管理员浏览他人提示词的修订历史，是产品决策（涉及隐私预期），
不该由测试轮次顺手决定。改 `[id]/versions.get.ts` 那一处也只是让死代码与同类一致，无实际收益。

### ⚠️ 已知潜伏项：`GET /api/settings` 的敏感字段过滤是空表（2026-11-05 查证）

`server/api/settings/index.get.ts` 的游客分支本意是「返回系统设置并**过滤敏感字段**」，
实现也真的遍历 `SENSITIVE_KEYS` 过滤 —— 但那张表：

```ts
const SENSITIVE_KEYS: string[] = []
```

**是空数组，等于什么都没滤。** 任何写进 `settings` 表 `user_id = 0` 的键值，都会原样发给匿名访客。

**当前无实际暴露**（已查证）：

| 查证项 | 结果 |
|---|---|
| 生产 `settings` 表 `user_id = 0` 那行 | `{}`（长度 2） |
| 匿名 `GET https://hao.bx9y.com.cn/api/settings` | 空对象，顶层键 0 个 |

所以这是**潜伏**而不是**泄露** —— 与 1.0.86 那次（读侧脱敏名单比写侧窄、生产 0 命中）同一类。

**为什么没改**：改 `SENSITIVE_KEYS` 的内容是产品决策（哪些键算敏感，取决于将来实际往
settings 里放什么），不该由测试轮次顺手决定。但它值得记住：**一旦有人在系统设置里存了
密钥/token/内部地址，会立刻变成公开泄露，且不会有任何东西提醒你。**

复现方法：匿名 `GET /api/settings`，检查响应里有没有你不想公开的键。

### 🔒 客户端真实 IP 的可信链：两条**不能碰坏**的部署事实（2026-11-05 查证）

全站的「一人一票 / 按 IP 限频 / 游客去重」都建立在**客户端 IP 可信**之上，而这条链
**不在代码里，在部署里** —— 代码侧怎么改都保不住它，nginx 配置或防火墙改一行就可能全废：

```
公网 → 宝塔 nginx(443/80，宿主机进程) → 容器 nginx(3090) → 应用(:3000)
                    │                          │
                    │ 追加真实 IP 到 XFF 末尾    │ 用 $remote_addr 覆盖 X-Real-IP
                    ▼                          ▼
        X-Forwarded-For: <伪造>, <真实>    应用只认 X-Real-IP
                                              （因为直连对端是内网，见 getClientIP）
```

**事实 ①：容器 nginx 必须用 `$remote_addr` 覆盖 `X-Real-IP`**，且 realip 三件套齐备
（`set_real_ip_from` + `real_ip_header X-Forwarded-For` + `real_ip_recursive on`）。
`real_ip_recursive on` 是关键：它从 XFF **右侧**取第一个非可信地址，所以客户端自己塞在
XFF 里的伪造值会被宝塔追加的真实 IP 顶掉。

**事实 ②：映射出去的 3090 绝不能对公网可达**（现由一条 DOCKER-USER 规则兜住）：

```
-A DOCKER-USER -i eth0 -p tcp -m conntrack --ctorigdstport 3090 -j DROP
```

**为什么 ② 是必需的 —— 实测过，不是推理**：直连 `127.0.0.1:3090` 并带
`X-Forwarded-For: 203.0.113.77` 时，容器 nginx 的访问日志里 `$remote_addr`
**就是 `203.0.113.77`**。因为对公网直连时链路里没有宝塔那一跳，XFF 里只有客户端
自己写的值，realip 只能采信它。**一旦 3090 对外暴露，任何人都能声称自己是任意 IP**，
事实 ① 的保护形同虚设。（宝塔经 `127.0.0.1:3090` 回源走 loopback，不匹配 `-i eth0`，正常放行。）

**怎么随时复查**（这两条此前没有任何检查，改坏了没人会知道）：

```bash
# 在服务器上跑（需要 docker + iptables，因此不进 CI）
bash scripts/verify-edge-ip-integrity.sh https://hao.bx9y.com.cn
```

它会：解析 nginx 配置确认**承载 `/api` 的 location** 都覆盖了 `X-Real-IP`
（纯静态路径如 `/favicon.ico` 不覆盖是无害的 —— 限流中间件第一行就是「非 `/api` 一律 return」）；
确认 3090 有丢弃规则；然后**行为验证**两端 —— 本地直连的伪造应被采信（证明确实需要 ②），
公网链路的伪造必须被真实 IP 顶掉（这是真正的安全断言）。非 0 退出 = 有断言的防线已破。

**踩过的坑（写脚本时）**：生产 `nginx.conf` 是 **CRLF** 行尾。不剥掉 `\r` 的话，
按 `$NF` 解析 `location ... {` 会得到 `"{\r"`，location 路径被解析成裸回车 ——
**不报错，但分类全错**（安静地错，比报错更糟）。脚本里已 `tr -d '\r'`。

### ⚠️ 状态字段 `state`：运维必读

**七档取值**，只有 `published` 对外可见：

    pending(待审核) / verified(已审核) / published(已发布) ← 仅此档公开
    offline(已下架) / invalid(已失效) / rejected(已驳回) / deleted(已删除)

- 非 `published` 档对匿名与搜索引擎一律返回 **404**（**不是 403** —— 403 等于承认「该 id 存在」）；
  sitemap 也不收录。
- **旧列仍在，但只是双写备份，判断可见性一律以 `state` 为准。**
  `status` 只有 `pending` / `approved` / `rejected` 三值、**粒度不够**：
  `verified` 与 `published` 的 `status` **都是 `approved`**，按 `status` 判断会把
  「已审核但还没发布」的条目误当已公开。选这个双写方案是为了回滚到 1.0.75 时数据仍自洽。
- `deleted` **不在**可设置档位里（只有软删除端点能产生），避免误把条目直接置为已删除。

**每次重启都会跑一次状态回填**（`backfillDealState`），这是**幂等**的，且有一条硬不变量：

> 回填只会产出 `deleted` / `invalid` / `rejected` / `pending` / `published`，
> **永远不会产出 `offline` 与 `verified`**。因此库里已是这两个值的行**必定是人工设置的**，
> 回填无权改写（所有步骤都带 `state NOT IN ('offline','verified')` 守卫）。

这条守卫是 1.0.78 才补上的，它防的是一个真实事故（见下节 ①）。

### 🐞 1.0.78 修的两个线上级 bug（都做过线上验证）

**① 每次重启，下架的条目自动重新上线**

回填按旧列重算，而「已下架」行双写的 `status` 仍是 `approved`（下架是主动行为，不改审核结论），
于是被回填算成 `published` —— **容器重启一次，所有下架条目就悄悄回到线上，且没有任何提示**。

本地复现：设为 offline → 重启 → 自动变回 published。
修法即上面的硬不变量。**线上实测：连续重启 3 次，分布纹丝不动**（回填日志出现 4 次，结果不变）。

> 中途我曾改成「用标记只回填一次」，结果 `third-batch-server` 的「旧库升级」用例立刻变红 ——
> 它揭示了那个设计过紧：运营脚本直连 SQLite 导入、只写 `status` 的行是真实存在的
> （本项目就干过：域名渠道批量导入），应当每次启动都能自愈。
> 最终形态是「每次回填 + 守卫保护人工档位」，兼得自愈与安全。

**② 管理员专属控件对「名单型管理员」不渲染**

`/api/auth/me` 与 `/api/auth/login` 只回数据库的 `is_admin` 列，**忽略了 `NUXT_ADMIN_USERS`**；
而服务端其余判定用 `isAdminUser()`（库列 **或** 名单，取或）—— 两边口径不一致。

后果：靠名单授权的管理员，前端 `authStore.isAdmin` 恒为 `false`，**所有管理员专属控件都不渲染**
（新加的状态选择器，以及既有的「精选对比」开关 —— 说明这是**既有**缺陷，非该轮引入），而 API 却放行。
修法：两个端点统一改用 `isAdminUser(user)`。

> 对当前线上**无影响**：生产管理员是 `admin_favs`，库中 `is_admin=1`，
> 所以状态下拉正常可见。此修复是为消除口径不一致与未来用名单授权的隐患。

### 🔧 更正：HEALTHCHECK 是有的（原文写反了）

本文档此前（1.0.69 及更早）记录「镜像**没有定义** `HEALTHCHECK`，别拿 `docker ps` 的 `(healthy)` 当证据」。
**该结论自 1.0.70 起已不成立**：`1.0.70` 那次就加了 HEALTHCHECK，`docker image inspect` 实测
`Config.Healthcheck=已定义`、容器 `Health.Status=healthy`、`FailingStreak=0`。
所以 `docker ps` 的 `(healthy)` **现在是可信的部署证据**；`/api/health` 仍可作应用层交叉验证。

## 历史：1.0.71 状态（2026-11-04）

生产现在运行的镜像由 GitHub Actions 构建并推送：

| 项 | 值 |
|---|---|
| **版本** | `1.0.71` |
| **来源提交** | `5a97dad855fcc78a9a37089de3237187b0bbbf10` |
| **镜像 label** | `org.opencontainers.image.version=1.0.71`、`revision=5a97dad…` —— 部署前拿它当**闸门**：不符就不重建容器 |
| **RepoDigest** | `ghcr.io/huanyu-a/favshub@sha256:757e82aaeaa9a13e2a15cf7986790bc39c64d1056c3e00b86d2e6ee0a6c56a9c`（1.0.70 是 `0572b7d2…`）|
| **CI run** | `41777123612`，`success`，**29 个 step 全 success** |
| **部署后验证** | 用**已提交的探针**跑 `post-deploy-verify.mjs` → **5 通过 / 0 失败**（`public-field-matrix` 17/0、`full-deal-row-audit` 两行都无 0 / 错误 0）|
| **健康检查** | `docker ps` → `Up (healthy)`；`State.Health.Status=healthy`、`FailingStreak=0` |
| **a11y 线上复核** | `/tokens/keys`、`/collections` 均有 `<main>`；`/`、`/tokens`、`/tokens/keys`、`/prompts`、`/collections` 五页均有 `lang="zh-CN"`。`/tokens` 列表页仍缺 `<main>`（该文件被另一团队占用，未触碰）|
| **回滚锚点** | 镜像 tag `rollback-20261104131025`（= 1.0.70 的 `0572b7d2…`）+ `data/backups/favshub.db.pre-1.0.71-20261104131025`（`integrity_check`=ok）|

> 完整回滚档（同日三个）：`rollback-20261104115453`(1.0.68) → `rollback-20261104123605`(1.0.69)
> → `rollback-20261104131025`(1.0.70)。

### 1.0.71 补的两件小事

1. **`/collections` 补 main 地标**：`.collections-page` 由 `<div>` 改 `<main>`（类选择器，不动外观）。
   至此除 `/tokens` 列表页外，站点各页都有 main 地标；`/tokens` 因文件被另一团队占用**未触碰**。
2. **门改结构判定，避免假红**：⑨ 段第 5 条原先是精确字面量比对，签名/换行微调就会把好代码判红；
   改成正则 `X-RateLimit-Reason',\s*asciiHeader\(`。实测双向：control 仍 252/0，reverted 仍 249/3。
   断言总数 964 → 1125（新增 `state-machine` 套件 107 项；2026-11-05 为密钥形态串脱敏加 7 项，又新增 `category-source-check` 单一真源守卫 47 项）。

### ⚠ 那轮「独立验证」中断了（如实记录）

我请 verifier 对 1.0.70 复验，它在写出 `REPORT-1070.md` 前**进程失败、无结论留下**（`.agents/t5-verify/`
下只有 1.0.69 的 `REPORT-1069.md`）。所以 1.0.70/1.0.71 的**回归门双向对照是我自己做的**，
不是独立第三方结论。我已在干净副本里（`git archive HEAD`，排除他人 WIP）完整复跑两轮：

    含修复    → 252 通过 / 0 失败 / exit 0
    回退一行  → 249 通过 / 3 失败 / exit 1

> 这条留在文档里，是因为「自己验自己」的说服力低于第三方 —— **下次仍应补上独立复验**。


> ⚠️ **「健康」的口径**：镜像**没有定义 `HEALTHCHECK`**（`docker inspect` 会报
> `Health=(no healthcheck defined)`）。所以只能背书**应用层**健康：容器内
> `/api/health` = `{"status":"ok","database":"connected"}`。
> 别拿 `docker ps` 的 `(healthy)` 当证据 —— 它不会出现。

### ✅ 已结案：详情页偶发渲染成「加载失败」（2026-11-04 定位并修复）

**症状**：持续并发下，若干详情页返回 **HTTP 200**，页内却是兜底文案「加载失败，请稍后重试」；
而 `docker logs` **干净**（0 条 `[SSR Error]`、0 条 `[API Error]`）—— 既不是 5xx，也不是能自证的限流 429。

**根因（本地起 instrumented 实例复现后定位）**，一条链四步：

1. 持续并发把同 IP 的**全站读桶**（`FAVSHUB_RL_SITE_READ_PER_MIN=600`）或**同 IP 并发槽**
   （`FAVSHUB_RL_SITE_CONCURRENCY=24`）打满 → `rateLimitError()` 触发；
2. 它把**中文标签**写进 `X-RateLimit-Reason`（`全站 读接口 每 IP 600 次/分钟`）。
   而 HTTP 头值只能是 ByteString（0–255）；
3. 非 ASCII 头值在**解析响应头**时抛
   `TypeError: Cannot convert argument to a ByteString because the character at index 0 has a value of 20840 which is greater than 255`
   （20840 = `全`）→ 本该是 **429** 的响应变成 **500**；
4. 该失败发生在**响应落盘阶段、不经过 error hook**，所以**服务端零日志**；
   SSR 详情页的内部取数拿到 500 后，`error.data` 不是 `{error}` → 回落成兜底文案「加载失败」。

**复现证据**（同一批 URL、1000 次详情页请求、并发 12，本地 instrumented 实例）：

| | 结果 |
|---|---|
| 修前 | `800 × status=500`（页内「加载失败」），`docker logs` 无痕 |
| 修后 | `800 × status=429`（`Retry-After: 1` + `x-ratelimit-reason: site-read-per-ip`），非 ASCII 头值 0 处 |

**生产验证（1.0.69 上线后）**：

- 容器内直连 app 把读桶打满：700 请求 → **恰好** `600 × 200` + `100 × 429`（阈值 600/分钟，分毫不差）。
  429 的 body 是 `{"error":"超出限频（全站 读接口 每 IP 600 次/分钟）：请在 59 秒后重试"}`，
  头是 `retry-after: 59` + `x-ratelimit-reason: site-read-per-ip`，**无任何非 ASCII 字节**。
- 对详情页连发 2232 次请求（并发 12）：`2034 × 429` + `198 × 200`，**0 个 500、0 个「加载失败」** ——
  同一突发档位在 1.0.68 上是**静默降级**，现在退化成**诚实、可退避的 429**。

**改法**（提交 `57670c8`；只动限流层，不碰业务逻辑 / 接口 / 数据库）：

- `X-RateLimit-Reason` 只写 **ASCII 短码**（`site-read-per-ip` / `site-write-per-ip` / `site-asset-per-ip` /
  `site-ip-concurrency` / `ai-quota` / `ai-token-concurrency` / `ai-ip-concurrency`）；
  人读的中文长文案留在 body 的 `data.error`（客户端契约不变，「错误文案里同时写清秒数」照旧）；
- 新增 `asciiHeader()` 兜底 percent-encode 非 ASCII —— **以后新加的中文标签也不会再炸**；
- **回归断言（第一版是错的，已被独立验证打回并重做）**：
  第一版在 `third-batch-ratelimit` 里加了「响应头全为 ASCII」（+9 项）。独立验证实测：
  **把 `asciiHeader(code)` 改回 `label`、重新构建后，该断言依然 115 项全过、退出码 0** ——
  因为 `rateLimitError()` 外层本就有 try/catch，中文头被**静默丢弃**，客户端收不到非 ASCII 头。
  它咬的是 latin-1 `é` 那类「Node 会接受并真上线」的值，**不是本次这条路径**，
  故按「纵深防御」保留，但标签已改成「无 latin-1 乱码」并注明**不是主证据**。
  真正的门重做在 `third-batch-detail.mjs` 的 **⑨ 段**（+5 项）：把全站读档压到 1/分钟，
  断言「页面**不再**回落成『加载失败』」+「页面诚实展示『超出限频』」+ 状态码语义 +
  源码仍走 `asciiHeader()`。**实测会真的翻转**：

  | 构建 | 结果 |
  |---|---|
  | 含修复 | 252 通过 / 0 失败，exit 0 |
  | 回退 `asciiHeader`→`label` | 249 通过 / **3 失败**，exit 1（`出现「加载失败」=1 次`） |

  套件与总数：`third-batch-ratelimit` 106 → 115、`third-batch-detail` 247 → 252，
  总断言 **962 → 976**（文档两处 + workflow 注释已同步，否则 CI 那步会红）。

> **教训（写给下一次）**
>
> 1. 「响应头写中文」这类错误**在服务端不留任何日志**，现场只剩**下游用户可见的兜底文案** ——
>    归因成本极高。凡是「**上游日志干净、下游有兜底文案**」的症状，优先怀疑**响应头/协议层**，而不是业务逻辑。
> 2. **限流会掩盖 bug**：排查时先确认「限流到底有没有真的触发过」，别在业务代码里空转。
> 3. `server/plugins/error-handler.ts:27-31` 记录的 2026-10-31「61 个详情页同时找不到接入信息区块 + 页面 500 +
>    事后无任何痕迹」，**与本例是同一失败模式**（限流触发 → 头含中文 → 500 且不走 error hook）。
>    那条注释当年的结论今天被证实：**「无法解释的瞬时 500」往往正来自这种「不走 error hook」的路径。**
> 4. **打限流会把自己打到云 WAF 拉黑**：用本机连发 700 个 API 请求后，本机 IP 连 TLS 握手都过不去
>    （`SSL_ERROR_SYSCALL`），而服务器自己访问一切正常。**验收请从服务器侧跑**，或换源 IP。

### ⚠ 待拍板（不是 bug，是取舍）：SSR 自取数也占访客自己的限流额度

限流中间件只作用于 `/api`，但**详情页 SSR 会内部再取一次** `/api/token-deals/<id>`（另加评论区一次），
这些**服务端自取数按访客 IP 计费**（每看一页约 2 次读额度）。后果：

- 正常访客要触发需要 ≈300 页/分钟，基本无感；
- 但**爬虫 / 批量抓取**会把自己的额度打满，之后**整批页面变 429**（现在至少是诚实的 429，不再静默 500）。

取舍：若把内部自取数豁免，页面就**永远不会因限流而降级**，但也**同时失去「爬虫刹车」**——
那层刹车目前正是由限流顺带提供的。**要不要豁免需要按业务意图拍板，我没有单方面改。**

### 1) 回归门重做：前一版是**装饰**，已被独立验证打回

v1.0.69 用「断言响应头全为 ASCII」守那次 429→500。独立验证用 `git archive 57670c8` 抽出确切 commit、
只把 `asciiHeader(code)` 改回 `label` 重新构建：**两边都是 115 通过 / 0 失败 / exit 0**。
因为 `rateLimitError()` 外层本就有 try/catch，中文头被**静默丢弃**，客户端收不到非 ASCII 头 ——
那条断言在当前技术栈下**不可能触发**（真实机制：`new Headers({...中文})` 直接抛 `value of 20840`）。
它并非恒真（latin-1 `é` 会被 Node 接受并真上线，客户端读回 `Ã©`，那种值它能抓），故按**纵深防御**保留，
但标签已改成「无 latin-1 乱码」并注明**不是主证据**。

真正的门重做在 `third-batch-detail.mjs` 的 **⑨ 段**（+5 项）：把全站读档压到 1 次/分钟并按 phase 重启实例，
断言**用户可见语义** —— 页面不得回落成「加载失败」、必须诚实显示「超出限频」、状态码是 429、
响应体仍带中文长文案、源码仍走 `asciiHeader()`。**实测会真的翻转**：

| 构建 | 结果 |
|---|---|
| 含修复 | 252 通过 / 0 失败，exit 0 |
| 回退 `asciiHeader`→`label` | 249 通过 / **3 失败**，exit 1（`出现「加载失败」=1 次`）|

该对照**我自己完整复跑了两次**（`git archive HEAD` 抽干净副本 → `pnpm build` → 跑套件 → 改一行 → 再
`pnpm build` → 再跑），两次结论一致；并把第 5 条断言从「精确字面量比对」改成正则
（`X-RateLimit-Reason',\s*asciiHeader\(`），避免未来签名微调让门**假红**，同时
`…, label)` 这种真回退仍被判红 —— 改写后 control 仍 252/0、reverted 仍 249/3。

断言总数 962 → **976**（ratelimit 106→115、detail 247→252）。`assertion-count.mjs --check-only` 实测
三条（DEPLOYMENT-STATE 两处 + workflow 注释）**全一致** —— 顺带更正 1.0.69 时的一处口径错误：
`--check` 只校验 `DEPLOYMENT-STATE.md`，**不校验 workflow 注释**（注释写错 CI 不会报警）。

> **教训**：「断言跑得通」不等于「断言守得住」。**证明一个回归门有效，唯一办法是把修复回退掉，看它红不红。**
> 我上一版没做这个实验就宣称「装了门」，是这次被独立验证打回的直接原因。

### 2) 无障碍：axe/Lighthouse 实测，修两条**全站性**缺陷

实测基线：`/tokens` **86**、`/tokens/keys` **91**、详情页 **90**（Best Practices / SEO 均 100）。

- **`html-has-lang`**：三页全红 —— `<html>` 从无 `lang`。已在 `nuxt.config.ts` 补
  `app.head.htmlAttrs.lang='zh-CN'`。线上复核：`/`、`/tokens`、`/tokens/keys`、`/prompts`、`/collections`
  **五页全部 `lang="zh-CN"`**。
- **`landmark-one-main`**：`/tokens/keys`（`.tokens-page`）与 `/collections`（`.collections-page`）
  原先都是 `<div>`，均改为 `<main>`（样式全用类选择器，不影响外观）。
  详情页 `/tokens/<id>` **本来就有** `<main class="deal-page-main">`，无需改动。
  线上复核：`/tokens/keys`、`/collections` 均存在 `<main>`。

**未修（如实标注，不假装修好）**：`color-contrast`（`/tokens` 6 处、`/keys` 9 处、详情页 **73** 处）、
`heading-order`（卡片里的 `h3`）、`label-content-name-mismatch`（卡片 `aria-label` 与可见文本）。
这三类属**设计取舍**且集中在 `components/tokens/*`（另一团队正在改），未单方面改 —— 需按视觉意图定。

### 3) 镜像补 `HEALTHCHECK`（补上长期缺口）

此前 `docker inspect` 恒报 `Health=(no healthcheck defined)`，`docker ps` 永远不显示 `(healthy)`，
运维只能手打 `/api/health`。本版加：
`HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1`
（用 alpine 自带 busybox wget，不额外装包）。上线实测：`Up (healthy)`、`FailingStreak=0`。

### ⚠ 发布时踩到的坑：**工作区的探针可能已先于代码前进**

`post-deploy-verify` 跑出 `public-field-matrix 15 通过 / 16 失败`，一度像是回归。
查下来是**另一团队刚改了工作区里的 `scripts/public-field-matrix.mjs`**（+23/-4），新增对
`summary` / `limits` / `requirements` / `verify_scope` / `faq` / `featured` 等**尚未发布字段**的断言；
而我部署的 commit 里这些字段**一个都没有**（`git show HEAD:…schema.ts | grep -c` = 0）。
换用**已提交版本**的探针（`git show HEAD:…`）再跑：**17 通过 / 0 失败**。

> **教训**：验收必须跑**与发布 commit 同版本**的探针，不能跑工作区里的。
> 多人共用一个工作区时，「探针比代码跑得快」会伪装成线上回归 —— 差一点就要回滚一个没坏的系统。
## 历史：1.0.68 状态（2026-11-04）

| 项 | 值 |
|---|---|
| **版本** | `1.0.68` |
| **来源提交** | `5058f61430817092f01fb177ba1326df5382f3d4` |
| **镜像 label** | `org.opencontainers.image.version=1.0.68`、`revision=5058f61…` —— 部署前拿它当**闸门**：不符就不重建容器 |
| **RepoDigest** | `ghcr.io/huanyu-a/favshub@sha256:cfdff281e4bc9b6219cd6bde792d87d82f37d84dc6f6df9c463cb488bea2b980`（部署前是 `9c927e97…`）|
| **容器 Image ID** | `sha256:50b0d6315d53c6721cbd1f846be5ed4ded8407f493ba16f40fd6bd9ec436bc1e` |
| **CI run** | #64（41765505327），`success`，03:11:04→03:14:45 UTC |
| **部署后验证** | `scripts/post-deploy-verify.mjs` → **5 通过 / 0 失败**（首次全绿；此前恒红的 `full-deal-row-audit` 已修好，见下）|
| **回滚锚点** | 镜像 tag `rollback-20261104111154`（= 1.0.67 的 `b7fb62c1…`）+ `data/backups/favshub.db.pre-1.0.68-20261104111154`（`integrity_check`=ok）|

当时两件事，性质不同：

1. **产品改动（进了镜像）**：评测头像 `<img>` 由 `:alt="r.author"` 改成 `alt=""`。
   那个头像紧邻 `.review-author`（同一行就印着作者名），再给 alt 等于让读屏读两遍；
   装饰性头像用空 alt，与卡片 favicon 的既有口径一致。
   已核对**已发布的客户端 chunk**：`/_nuxt/DyGcuVhm.js` 里渲染成
   `{key:0,src:d.avatar,alt:"",loading:"lazy",onError:…}`。
   注意：生产现有评测**没有带头像的**，所以线上页面不出现这个 img（条件未命中）——
   该结论得自发布的 bundle，不是页面 HTML，别误当成「线上已验证」。

2. **工具改动（不进镜像，推上去即生效）**：`scripts/full-deal-row-audit.mjs` 的判据修正，见下。

### 通告行审计的判据修正（2026-11-04）

`full-deal-row-audit` 此前**每次部署都会红一条**。查下来是判据没覆盖一个**合法**组合：
`call_url` 为空（结构上不可能有「API 地址」行）+ 需要抽邀请码（SSR 阶段「领取地址」行被有意扣住）
→ 「接入信息」区块两行皆空。用改动前的镜像（`rollback-20261104111154`）配生产库副本来跑同一页，
该区块与线上**逐字节同构**（同为 `<h4…>接入信息</h4><!----><!----></section>`、同为 `is-disabled`
按钮）；两版正文的差异只有 `alt="Logo"→"FavsHub"`（+3 字符）与 Vue scope-id / buildId 取值 —— 确认不是回归。

改动（提交 `4136b06`）：

- 新增第 4 条分支「需抽码·无 API」（判据取自组件自身的 `claimReady`/`showApiRow`/`apiReady`，
  即 `components/tokens/TokenDealDetail.vue:1140-1180`），不再把合法中间态报成「两行都无」；
- 「区块整个拿不到」从「两行都无」改归「**错误（无法判定）**」，并附上**页面里实际看到的东西**；
- 这种情况改**退避重试**（默认 3 次，`--retries` 可调）后才上报 —— 真回归不会因重试变绿
  （已反向验证：把豁免关掉、或把 `call_url` 换成实值 → 仍 exit 1）；
- 大面积拿不到区块时额外点名提示「更像限流/降级，**不要据此回滚**」。

独立验证随后还查出**一处不对称**（我自测没覆盖）：脚本原先把占位符写成**字面量表**，
而真源 `server/utils/invite-codes.ts` 的 `CLAIM_PLACEHOLDER_PATTERN` 与组件
`TokenDealDetail.vue:1110` 都是正则 `/[｛{](?:邀请码|code|invite_code)[｝}]/` ——
认**全角括号 + 拉丁 key**，于是 `｛code｝` 这类写法会让**合法**页被误报成「两行都无」
（方向是误报，偏保守，不会掩盖真回归；当时生产那条用的是半角 `{邀请码}`，未受影响）。
已改为与真源同形的正则（提交 `ed2b8ec`，仅脚本、不进镜像），并用独立验证留下的
mock 用例回归：全角词组从 `exit 1` 变 `exit 0`，而「`call_url` 有实值却不渲染 API 行」的
真回归仍 `exit 1`。**教训：验证脚本的判据也是代码，必须与产品真源同形，否则它自己会漂移。**

## 历史：1.0.67 状态（2026-11-04）

当时运行的镜像由 GitHub Actions 构建并推送：

| 项 | 值 |
|---|---|
| **版本** | `1.0.67` |
| **来源提交** | `b4b1a40715bfbb2a27ff4f705f077b64f7b4b875` |
| **`latest` / `1.0.67` / `sha-b4b1a40`** | 三者指向**同一个** digest：`sha256:9c927e975a1d1a65a37153c880d53db09127757da34f203356a1ebfa47dd8edd` |
| **容器 Image ID** | `sha256:b7fb62c1b63985e0438a9328ac5a2353af5637aeebe17aed78a962fc79771460` |
| **CI run** | #63（41757199103），约 4 分 8 秒，全步 success，962 项断言 |
| **部署后验证** | `scripts/post-deploy-verify.mjs` → **4 通过 / 1 失败**；失败项 `full-deal-row-audit` 是**改动前就存在**的既有数据边角，见下方「1.0.67 的已知既有失败」|
| **回滚锚点** | 镜像 `rollback-202611040950`（= 旧的 `c9890971414a`）+ `data/backups/favshub.db.pre-1.0.67-20261104095305`（`integrity_check`=ok）|

- 本次改了什么（纯 SEO / 分享卡片，**不涉及业务逻辑、接口与数据库**）：
  - **/tokens 全段换用专属分享封面**：新增 `public/images/og-cover-tokens.png`（1200x630，154413 B）；
    `pages/tokens/index.vue`、`keys.vue`、`[id].vue` 各自在页面级 `useHead` 覆盖 `og:image` /
    `og:image:secure_url` / `og:image:alt` / `twitter:image` / `twitter:image:alt`（共 5 键，实测各只出现 1 次，
    页面级正确压过 `layouts/default.vue` 的默认值）。旧 `public/images/og-cover.png` **一字未动**，
    首页 / 精选集 / 提示词等页面继续用它（`og:*/twitter:*` 17 键与部署前逐键 IDENTICAL）。
  - **修掉「图片 alt 描述错对象」**：`og:image:alt` 与 `twitter:image:alt` 原先由布局统一取 `siteTitle`
    （"FavsHub-网址导航与智能书签管理工作台"）—— 对 Token 通告页来说描述的是**首页那张封面**，
    属真实缺陷；现在三页各自给出与图内容一致的 alt（详情页为 `computed`，随 deal 变化）。
  - **全站 8 处页头 logo 的 `alt="Logo"` → `alt="FavsHub"`**：`alt="Logo"` 是无意义占位符，
    且它是「返回主页」链接的**可访问名**。只改属性、不动任何图片；页脚原本就是 `alt="FavsHub"`，
    未触碰（残留 `alt="Logo"` 现在为 0）。
  - `twitter:card` 三页**保持 `summary`**（用户明确：新图缩到小图时中心内容仍完整可见）。

#### 1.0.67 的已知既有失败（**不是本次改动引入的**，2026-11-04 已用旧镜像实证）

`post-deploy-verify.mjs` 的 `full-deal-row-audit`（「两行可见性」回归哨兵）报 **「两行都无 1」**（期望 0），
命中 `deal_1793671760979_8xit89`（AutoClaw，`category=client`）。

- **成因是数据边角，不是渲染回归**：该通告 `call_url` 为空 → 结构上不可能有「API 地址」行；
  同时 `has_invite_code=true` / `claim_url_has_placeholder=true` → SSR 阶段不抽码，
  「领取地址」行被有意扣住（页脚按钮呈 `is-disabled`，`title` 为「该平台需邀请码，抽取后自动生成领取地址」）。
  两条叠加 → SSR 的「接入信息」区块两行皆空；客户端挂载抽到码后该行才出现。
  即 `full-deal-row-audit` 的四分支判据没有覆盖「无 `call_url` **且** 需抽码」这一组合。
- **为什么 1.0.66 那次报 0 失败**：该通告创建于 `2026-11-03 10:09`，**晚于** 1.0.66 的部署后验证（2026-11-02）。
  也就是说这是「新数据触发了旧判据的盲区」，与 1.0.67 无关。
- **实证手法（可复现）**：把 `rollback-202611040950`（= 旧生产镜像）用**生产库副本**
  （`sqlite3 … ".backup"` 到 `/tmp/pre/`）在服务器本机 `docker run` 起来，同一详情页 URL 渲染出的
  「接入信息」区块与线上**逐字节同构**（同为 `<h4 …>接入信息</h4><!----><!----></section>`、
  同为 `is-disabled` 按钮）。两版**正文**的全部差异只有 `alt="Logo"→"FavsHub"`（+3 字符）与
  Vue scope-id / buildId 的取值；**head 之外的业务内容零差异**。验证后已删除临时容器与 `/tmp/pre`。
- **未修**：属产品/数据口径决策（补第 5 条判据，还是让该组合回退显示领取行），
  不属本次「换图 + 修 alt」的范围，留待单独评估。下一位部署者看到这条 **不必回滚**。
- **2026-11-04 已处理**：判据已补（提交 `4136b06`），见 1.0.68 一节的「通告行审计的判据修正」。

## 历史：1.0.66 状态（2026-11-02）

当时运行的镜像由 GitHub Actions 构建并推送：

| 项 | 值 |
|---|---|
| **版本** | `1.0.66` |
| **来源提交** | `a0125060e1f94a99429852d2f5c50b53cc2440f2` |
| **`latest` / `1.0.66`** | 指向当前最新构建 |
| **CI run** | #61（41430721119），21 步全过，962 项断言 |
| **部署后验证** | `scripts/post-deploy-verify.mjs` → **5 通过 / 0 失败** |
| **重构与优化** | 侧边栏二级子菜单样式内置进 `layouts/admin.vue` 并更新 CSS 版本戳，彻底解决子分类未正确纵向换行的问题 |
| **技能包版本** | `favshub-data-ops` **`v1.11.0`**（全面优先推荐 Hermes 方案）|

- 核心特性已上线：
  - **修复子分类正确纵向换行**：在 `layouts/admin.vue` 增加 scoped 样式并更新 `admin.css?v=20261102`，确保 `.nav-submenu` 和 `.nav-subitem` 呈现清晰优雅的纵向列表布局，不再受浏览器旧静态缓存挤在单行；
  - **排版彻底紧凑化与二级子菜单折叠合并**（沿用 1.0.65 架构）。

## 历史：1.0.65 状态（2026-11-02）
  - **在线连通性自检（`POST /api/admin/bot/test`）**：在管理后台一键发送测试群消息，即时回显成功/失败诊断；
  - QQ 机器人官方 OpenAPI 直连（`api.bot.qq.com` 纯 HTTPS 无状态直连，零第三方框架依赖）；
  - 自动处理 `304003` 网址未报备降级、`40054010` 禁止URL降级、自增 `msg_seq` 防 `40054005` 消息去重拦截；
  - `40034105` 主动权限、`40034100` 频控、`40054002` 禁言等高频状态精准中文诊断；
  - 多 QQ 机器人与多群 OpenID 广播，目标前缀规范化（剥离 `qqbot:`）；
  - 官方 Webhook 入站（`/api/bot/qq`）：原生 Ed25519 握手与被动回复支持。

## 历史：1.0.57 状态（2026-11-02）
  - **在线连通性自检（`POST /api/admin/bot/test`）**：在管理后台一键发送测试群消息，即时回显成功/失败诊断；
  - QQ 机器人官方 OpenAPI 直连（`api.bot.qq.com` 纯 HTTPS 无状态直连，零第三方框架依赖）；
  - 自动处理 `304003` 网址未报备降级、`40054010` 禁止URL降级、自增 `msg_seq` 防 `40054005` 消息去重拦截；
  - `40034105` 主动权限、`40034100` 频控、`40054002` 禁言等高频状态精准中文诊断；
  - 多 QQ 机器人与多群 OpenID 广播，目标前缀规范化（剥离 `qqbot:`）；
  - 官方 Webhook 入站（`/api/bot/qq`）：原生 Ed25519 握手与被动回复支持；
  - 游客通告订阅（`favshub-data-ops` v1.11.0）：支持纯 Python 原生直连 QQ 官方机器人群推送，脱离 Hermes 依赖。

## 历史：1.0.56 状态（2026-11-02）
  - 多 QQ 机器人与多群 OpenID 广播，目标前缀规范化（剥离 `qqbot:`）；
  - 官方 Webhook 入站（`/api/bot/qq`）：原生 Ed25519 握手与被动回复支持；
  - 游客通告订阅（`favshub-data-ops` v1.11.0）：支持纯 Python 原生直连 QQ 官方机器人群推送，脱离 Hermes 依赖。

## 历史：1.0.55 状态（2026-10-31）

**手工组装补丁镜像的历史到此结束。** 生产现在运行的镜像由 GitHub Actions 构建并推送：

| 项 | 值 |
|---|---|
| **版本** | `1.0.55` |
| **来源提交** | `417696cb13f5d1067734ea1c25f49b4727e825fd` |
| **镜像 ID** | `sha256:421e28c86819…` |
| **GHCR 索引 digest** | `sha256:389c6605d719edf25161ef002209974e62e05b16234a5ea2d34ad8f712e7ef71` |
| **`latest` / `1.0.55` / `sha-417696c`** | 三者指向**同一个** digest（上面那个）|
| **CI run** | #50，6 分 18 秒，21 步全过，962 项断言 |
| **部署后验证** | `scripts/post-deploy-verify.mjs` → **5 通过 / 0 失败** |
| **回滚锚点** | `ghcr.io/huanyu-a/favshub:fix-col404-4c33a83`（`sha256:01e3ed69…`，本地仍在）|

镜像里的 OCI 标签可自证来源（`docker inspect <img>`）：

```
org.opencontainers.image.version  = 1.0.55
org.opencontainers.image.revision = 417696cb13f5d1067734ea1c25f49b4727e825fd
```

### ⚠️ 但「推送前不要 pull」这个坑**没有消失**，只是这次躲过了

下面那一大段保留原文 —— 它是**每一次发版都会重新遇到**的操作顺序问题，
不是一次性事故。规则：

> **push → CI 跑完 → 先确认 GHCR `latest` 的 digest 变了 → 才 `pull`。**

判断方法（这次就是这么做的）：

```bash
docker buildx imagetools inspect ghcr.io/huanyu-a/favshub:latest | grep -m1 Digest
```

它必须等于 CI 里那个 `sha-<短提交>` 的 digest。**跳过这一步就可能把生产拉回旧版却以为在升级。**

## 历史：2026-10-31 之前的状态（保留原记录）

| 位置 | 当时的内容 |
|---|---|
| **GHCR 上的 `latest`** | `1.0.54`（`sha-07017b8`）= 仓库 `origin/main` 的快照 |
| **生产服务器本地 `latest`** | 手工组装的镜像 **`fix-col404-4c33a83`**（`sha256:01e3ed69…`），**比 GHCR 新** |
| **生产容器实际运行** | 就是上面那个手工镜像 |

因为 `compose.yaml` 写的是 `image: ...:latest` + `pull_policy: if_not_present`，
**在当时执行 `docker compose pull favshub` 会把生产拉回 `1.0.54`**，
丢掉下面这 11 项修复：

### 佐证：本地镜像根本没有 RepoDigests（2026-10-31 实测）

这一条不是推测，有直接证据。逐个查 `docker inspect <img> --format '{{.RepoDigests}}'`：

| tag | RepoDigests |
|---|---|
| `latest` | **（空）** |
| `fix-col404-4c33a83` | **（空）** |
| `fix-describe-cdaaf47` | **（空）** |
| `rollback-20261010` | **（空）** |

经 `docker pull` 得到的镜像，Docker 一定会记录 `RepoDigests`（形如
`ghcr.io/…@sha256:…`）。**全为空 ⇒ 这台机器上的 favshub 镜像从未从 registry 拉过**，
都是本地构建 / `docker load` 来的 —— 与「手工组装补丁镜像」的部署方式吻合。

> **2026-10-31 部署后这条已改变**：执行过 `docker compose pull` 之后，
> `latest` 现在带 digest 了 —— `ghcr.io/huanyu-a/favshub@sha256:389c6605…`。
> 也就是说 **RepoDigests 是否为空，本身就是「这台机器上的镜像来自哪」的判据**：
> 为空 = 手工镜像，有值 = registry 拉取。下次怀疑「生产跑的到底是什么」时可以直接看它。

两边实际的 digest：

```
GHCR latest : sha256:7264b8f9b383f24131644489d5aa7f9157c0f61d5b5bfae3552a54d5c3846fe6
本地 latest : sha256:01e3ed69821bcce630df68974927ac54905cb2b3b7169c081ea1aa3ecda38806
```

**顺序必须是：push → CI 推完 → 先确认 GHCR latest 的 digest 变了 → 才 pull。**
跳过「确认 digest」这一步，就可能把生产拉回旧版却以为在升级。

另外记一个容易误会的点：`pull_policy: if_not_present` 只影响 **`compose up` 时
要不要自动拉**，对显式 `docker compose pull favshub` 无效 —— 那条命令一定会去拉。

| # | 修复 | 提交 |
|---|---|---|
| 1 | 无码时隐藏整条「领取地址」行 | `18cdcfc` |
| 2 | 「API 地址」行不再被误隐藏（曾影响 39/46 条通告） | `18cdcfc` |
| 3 | 公开事件流不再下发邀请码占位符与码池明文 | `b04916f` |
| 4 | 公开详情不再透传 `deleted_at` / `invalid_reason` | `3d7c569` |
| 5 | AI 通道内部字段清单补齐（3 → 5 项） | `d4b8962` |
| 6 | 公开列表同样剔除 `deleted_at` / `invalid_reason` | `144fc9c` |
| 7 | `prompts` 列表不再透传 `deleted_at` | `99b2f01` |
| 8 | `prompts` 详情同样不下发 `deleted_at` | `d4c2c24` |
| 9 | `prompts` 已软删除条目不再对他人/匿名公开（回收站私有化） | `a6f1155` |
| 10 | `/api/ai/describe` 字段字典不再宣称已下发的字段 | `cdaaf47` |
| 11 | `/collections/<不存在>` 返回 404，不再软 404 | `4c33a83` |

**正确顺序**：先把本地提交推送到 `origin/main` → 等 CI 构建完 → 再 `pull`。
推送后 CI 先跑 **共 25 个套件**（8 个自包含：`private-ip-check` / `sanitize-test` /
`ssrf-pin-check` / `category-source-check` / `favicon-resolve-check` / `admin-filter-params` /
`admin-filter-wiring` / `lib/free-port.test`；
17 个跑产物，含
`second-batch-e2e` / `third-batch-detail` / `admin-invalid-filters` / `state-machine` /
`high-cost-endpoint-ratelimit` / `favicon-fallback-check` 等，共 **2374 项断言**），另加 `ts:check`、
完整 `pnpm typecheck` 与文档数字一致性检查，通过才构建镜像。

| 套件 | 断言数 | 需要 Node 22 |
|---|---|---|
| `ts:check`（具名导入） | 995 | |
| `private-ip-check` | 102 | **是** |
| `sanitize-test` | 17 | **是**（`--experimental-strip-types`） |
| `ssrf-pin-check` | 18 | 含**仓库内固定 fixture** TLS 靶标的正/负例（不再依赖 openssl）+ 证书过期与 SAN 守卫；另有 3 条**生产源码**漂移断言（禁 `rejectUnauthorized: false` / 禁空 SNI / 必须走 lookup 钉地址） |
| `category-source-check` | 86 | **是**（`--experimental-strip-types`） |
| `favicon-resolve-check` | 36 | **是**（`--experimental-strip-types`） |
| `cache-privacy-check` | 15 | 含密钥形态串脱敏 7 项 |
| `key-copy-visibility` | 24 | 明文出口契约：拒绝分支 404 文案一致 / 不入缓存 / 列表遮蔽 vs copy 完整 |
| `ai-api-gate` | 270 | AI 数据通道：PAT/JWT 通道隔离、scope 分级、MCP 工具权限、写删与跨用户隔离、dry_run、审计（253 项套件断言 + 17 项编排检查） |
| `head-injection` | 41 | SSR head 注入契约：管理员 TDK 与用户可控标题/摘要进 head 的转义（含判定器自检 8 项） |
| `deal-subscriptions` | 53 | 游客订阅生命周期：token 形态 / 404 文案一致性 / PATCH 白名单 / 退订 / 总闸门 / 限流 IPv6 按 /64 聚合 |
| `public-secret-scan` | 23 | 公开面密钥泄露：明文只允许出现在 copy 端点；`/api/settings` 按值脱敏 + 不得误杀正常设置 |
| `api-public-surface` | 268 | 全站 229 个端点的「未登录可达」白名单（27 个）+ 429/5xx/超时三类污染检查 |
| `admin-auth-guard` | 225 | 管理后台 81 个端点：未登录全拒 / IDOR / 提权 / 普通用户白名单（8 个）+ 不含他人数据 |
| `second-batch-e2e` | 165 | 含 URL 协议白名单回归 15 项 |
| `third-batch-detail` | 252 | |
| `third-batch-notify` | 161 | |
| `third-batch-ratelimit` | 115 | |
| `third-batch-server` | 147 | |
| `state-machine` | 107 | |
| `admin-filter-params` | 31 | **是**（`--experimental-strip-types`）后台筛选参数构造器：空值不发 / `search` trim / `invalid_reason` 只随已失效视图发 + **前后端参数名漂移守卫**（锚在服务端真实读取处 `query.<param>`，先剥注释） |
| `admin-invalid-filters` | 102 | 后台通告筛选契约：「已失效」面板七个筛选 + 三档 chip 计数口径一致性（**已下架 `state='offline'` 自 2026-12-14 并入「判定失效」档**，含 classify 顺序陷阱与「字段已取消」的反向断言）+ **队列视图（全部/待审核/已发布…）每个筛选档位**；自建库自播种（含游客行 + 各维度错开下标，避免真空用例） |
| `admin-filter-wiring` | 46 | **是**（`--experimental-strip-types`）后台筛选栏**接线守卫**：模板控件 ↔ 脚本状态 ↔ 视图 filterState ↔ `ADMIN_DEAL_FILTER_FIELDS` 四条链对账；下拉选项只许来自共享表（禁手写非空 option）；六张选项表与服务端白名单值集**双向相等** |
| `free-port` | 19 | 空闲端口工具单测：4 条**反例**（ABI 不匹配 / 未就绪 / `ECONNREFUSED` / `EACCES` 必须**不**判为端口冲突）+ 换端口重试行为 + 真子进程竞态 |
| `high-cost-endpoint-ratelimit` | 28 | 真实 Nitro + 临时 SQLite：search 30/min、upload-preview 20/min，认证/参数顺序、分桶隔离、L3 `Retry-After` 与清理 |
| `favicon-fallback-check` | 8 | 公共域名取图失败 302 到站内通用 SVG；非法/私有域名仍 400；缓存、回环靶标与进程清理 |
| **合计（断言）** | **2374** | |

> 2026-11-09：上表的 `ts:check` 之前写 954，实测 963（早已过时，无人发现 ——
> 因为它那一列**不参与** `assertion-count` 的总数校验，脚本明确不计入）。
> `ssrf-pin-check` 由 12 → 13：那条依赖公网的 TLS 断言改成**本地自签靶标的正/负两例**，
> 顺带修掉它的「网络不通就静默跳过」——详见「1.0.98 之后的门禁自身修正」一节。
>
> 2026-11-09 独立审查后补到 **16**：审查者往**生产源码**注入 `rejectUnauthorized: false`
> 时该套件仍 13/0 全绿 —— 因为负例只覆盖套件自己那份**复刻件**，真实出站路径无人守。
> 现补 3 条源码漂移断言（禁 `rejectUnauthorized: false`、禁空 `servername`、
> 必须经 `lookup` 钉已校验地址）。反向验证：注入后如实报红。
> 另修 `assertion-count.mjs` 文档正则漏检本文件 `:13`「断言总数」写法
> （只改那一处曾仍打印「✓ 一致」并 exit 0），以及 `admin-invalid-filters` 里
> 一条 `[].every()` 恒真的**真空断言**（队列里全无游客行 → 现补一行游客行）。

`sanitize-test` 与 `private-ip-check` 都要 **Node ≥ 22.6**（`--experimental-strip-types`
直接加载 `.ts` 源文件），CI 用的是 `node-version: 22`，不要降到 20 ——
在 Node 20 下 `private-ip-check` 会报 `ERR_UNKNOWN_FILE_EXTENSION ".ts"` 而**假失败**。

**不在 CI 里**（需真实环境或直接打生产，故列为部署后手动核对项）：
`ai-api-smoke-read`（122 项）、`public-field-matrix`（17 项）、`full-deal-row-audit`。

### 生产镜像落后 HEAD 的那部分：既有注释，也有**功能修复**

生产跑的是 `fix-col404-4c33a83`，HEAD 比它多 **36 个提交**（14 个文件，+504/−62）。

⚠️ **2026-10-31 更新：此前这里写「改动 100% 是注释」，该结论已失效。**
后续几轮审查又发现并修了 3 处**真实运行时缺陷**，所以这次部署**不再是纯追平**：

| 文件 | 改动性质 | 影响 |
|---|---|---|
| `server/utils/deal-events.ts` | **功能**：`containsPoolCode` 加最小码长 4 位 | 防止短码（如 `"a"`）让公开链接被误清空 |
| `server/utils/ai-service.ts` | **功能**：`listPrompts` 补 `?recycle=1` 分支 | 此前文档承诺了该能力但代码没实现（静默失效） |
| `server/api/mcp.post.ts` | **功能**：`list_prompts` 暴露 `recycle` 参数 | 此前 REST 能用、MCP 用不了 |
| `server/api/prompts/[id].get.ts` | 纯注释 | 无 |
| `server/api/prompts/index.get.ts` | 纯注释 | 无 |
| `server/api/token-deals/[id].get.ts` | 纯注释 | 无 |

其余提交改的是 CI 配置、部署文档、测试脚本、AI 技能包（`favshub-data-ops/` 1.10.2 → 1.10.3）、
manifest（`skill-manifest.ts` / `public/skills/*.json`）。

**结论（已修正）**：
- 部署后**有**行为变化，共 3 处，都是「堵漏 / 补承诺」，不是新功能界面；
- 这 3 处对现有数据的影响面**当前为 0**（生产码池 3 个码均 ≥6 位；提示词 46 条、
  0 条软删除），所以**上线不会立刻改变可见结果**，属于预防性修复；
- 回滚到 `4c33a83` 会丢掉这 3 处修复与前 11 项修复 —— 但**不会**造成数据不兼容
  （零 schema / 零迁移改动，见下）。

### CI 里新增的三个 e2e 套件

`second-batch-e2e`（150）/ `third-batch-notify`（161）/ `third-batch-detail`（247）/ `third-batch-server`（147）
原先**从未进过 CI**。它们需要 `.output/`，所以排在 `pnpm build` 之后；实测合计 9–15 秒。

⚠️ **这些套件内部 `spawn('node', ...)` 取 PATH 上的 node，而 `better-sqlite3` 是原生模块、
ABI 与 Node 大版本绑定。**手工在本地跑时，必须用「装 `node_modules` 的那个 Node」去跑，
否则会得到极具误导性的报错「应用 30s 内未就绪」（真实原因藏在应用 stderr 的
`NODE_MODULE_VERSION xxx vs yyy`）。CI 里 install 与 run 都是 node 22，不会遇到。

## 回滚档

服务器上按 tag 保留了逐次部署的镜像，回滚只需改 `compose.yaml` 的 tag 并 `up -d`
（**不要**先 `rmi`）。

**注意同一镜像可能有多个 tag**，不占额外空间。

| tag | 内容 |
|---|---|
| **`1.0.79` = `latest`** | **CI 正规镜像（当前生产，`sha256:7ea729a4…`）** |
| `rollback-1.0.78-20261105012129` | 1.0.78 —— **修了「重启复活下架条目」+「管理员控件不渲染」** |
| `rollback-1.0.76-20261105010809` | 1.0.76 —— 状态收敛首版，**没有**上面那条重启守卫 |
| `rollback-1.0.75-20261105003555` | 1.0.75 —— `state` 之前最后一版，**只认旧四列** |
| `rollback-1.0.71-20261104184912` | 1.0.71 |
| `rollback-20261104131025` / `rollback-20261104115453` … | 更早的手工镜像档（见「历史」各节） |

数据库备份同步留存：`data/backups/favshub.db.pre-1.0.79-*`、`…pre-1.0.78-*`、
`…pre-state-migrate-*`（状态迁移前）等。

### ⚠️ 本轮回滚有两个**版本相关**的坑，回滚前必读

**① 回滚到 `1.0.75` 及更早 → 「已审核」与「已下架」条目都会变成公开**

`1.0.75` 及更早**不认 `state` 列**，只读旧四列。而这两档的双写 `status` 都是 `approved`，
且 `deleted_at` / `invalid_at` 均为空 —— 在旧版眼里就是「审核通过且未失效」，于是**会直接出现在前台**。

> **2026-11-05 实测确认（不是推断）**：把生产库副本改出一条 `verified`、一条 `offline`，
> 用 `rollback-1.0.75-*` 镜像起独立容器读该副本 —— **两条都出现在公开列表里**。
>
> 复现方法：把库副本 `docker cp` 进一个 `-e NUXT_DB_PATH=/data/probe.db` 的临时容器再重启。
> **务必先自校验探针库真被读到**（公开条数应 ≈72，若为 10 则是容器自建的空库，结论无效）——
> 我第一次就踩了这个坑：`-v 宿主目录:/data` 被本地路径转换改写成了 `$/mnt/t/data`，
> 挂载根本没生效，而**对照组也 404** 正是暴露它的信号。
>
> 教训：**先验证测试装置本身，再采信它的结论。** 反过来我最初的推理是「`offline` 语义一致、无风险」，
> 实测证明推理是错的 —— 两档都泄露。

- **当前线上安全**：`verified` 与 `offline` 计数**均为 0**（13 条域名渠道尚未置为已审核）。
- **回滚前先查**，非 0 就先把这几条在后台改回「待审核」再回滚：

      SELECT state, COUNT(*) FROM token_deals
      WHERE state IN ('verified','offline') GROUP BY state;

- 其余档位（`published` / `pending` / `rejected` / `invalid` / `deleted`）在旧版下语义一致，无此风险。

**② `1.0.76` / `1.0.77` 不要单独回滚**

这两版缺 `1.0.78` 加的回填守卫，**每次重启都会把 `offline`（已下架）条目复活成 `published`**。
要回就回 `1.0.78` 或 `1.0.79`。

> 双写旧列（`status` / `deleted_at` / `invalid_at` / `invalid_reason`）就是为了让回滚路径存在 ——
> 代价就是上面 ① 这条语义差，故必须写在这里而不是散在提交信息里。

## 为什么用「补丁镜像」而不是完整重建

服务器 `apk add gcc` 走官方源极慢，所以不在服务器上跑完整 `docker build`。

**2026-10-31 补了量化数据**（此前只记「>18 分钟未完成」，看不出是卡死还是慢）：

```
apk add curl  （13 MB）→ 1 分 55 秒   ≈ 113 KB/s
apk add gcc 全套（188 MB）→ 按此速度约 28 分钟
实际跑              → 17 分钟后仍停在 (12/30) Installing gcc
```

**结论：不是卡死，是带宽只有 ~110 KB/s。** 完整 build（apk + `pnpm install` +
`pnpm build`）预计 40–60 分钟，**只可当兜底，不可当常规路径**。
日常仍是「CI 建镜像 → 服务器 `pull`」（pull 走 mihomo 代理，快）。

当前做法是**本机构建 → 只拷贝产物**：

```dockerfile
FROM ghcr.io/huanyu-a/favshub:latest
COPY .output/server/chunks      /opt/favshub/.output/server/chunks
COPY .output/server/index.mjs   /opt/favshub/.output/server/index.mjs
COPY .output/server/package.json /opt/favshub/.output/server/package.json
COPY .output/public             /opt/favshub/.output/public
```

**关键：不拷贝 `node_modules`。** 本机是 macOS（`.node` 为 Mach-O），容器是
alpine（musl x86_64）。把本机的原生模块带进去会报 `Error loading shared library`。
保留基础镜像自带的 musl 版本。

打包时用 `COPYFILE_DISABLE=1 tar czf`，否则 macOS 的 `._*` 文件会让 `docker build`
报 `Unexpected "\x00"`。

## 本地构建的两个必需动作

1. **重签原生模块**（本机 Node 是硬化运行时签名，adhoc 签名的 `.node` 加载会失败）：
   ```bash
   for f in $(find .output/server/node_modules -name "*.node"); do
     codesign -f -s - --entitlements <ent.plist> "$f"
   done
   ```
2. **还原被构建改写的文件**（`build` 会重写这两个，不该提交）：
   ```bash
   git checkout -- public/skills/favshub-data-ops.json server/utils/skill-manifest.ts
   ```

## 验证清单（每次部署后）

> **一键版（推荐）**：`node scripts/post-deploy-verify.mjs`
> 它按顺序跑下面 5 项、逐项判定、**任一项失败即非零退出**。
> 加 `--skip-suites` 只跑 curl 那几项（几秒出结果）。

```bash
# 1) 健康检查（期望 200）
curl -s -o /dev/null -w "%{http_code}\n" https://hao.bx9y.com.cn/api/health

# 2) 公开出口 × 内部字段 全矩阵探针（**判据是 0 失败**；通过数随数据浮动）
#    2026-11-09 实测 18 通过 / 0 失败。别把 18 当固定期望：
#      · `token_keys` 空表时该档记「跳过」（skipped 不计入通过，也不冒充验过）；
#      · 「详情页 SSR」档按库里通告条数抽 3 条，条数少时档数就少。
#    改前的 2 项失败（`token-keys` 与 `Key 页`）是**同名字段假阳性**，本轮查清并修掉：
#    `token_deals.source_url` 是内部留痕（永不下发），`token_keys.source_url` 是原帖地址
#    （对外契约 18 字段之一）。豁免改为**按端点**生效，不再按字段名全局生效。
cd favshub-nuxt && node scripts/public-field-matrix.mjs

# 3) 全量通告「两行可见性」审计（期望 两行都无:0 / 错误:0）
#    这是「API 地址行被误隐藏」那个 bug 的回归哨兵
node scripts/full-deal-row-audit.mjs        # 支持 --base / --limit / --concurrency

# 4) 软 404 回归（期望 404）
curl -s -o /dev/null -w "%{http_code}\n" -H "User-Agent: Mozilla/5.0" \
  https://hao.bx9y.com.cn/collections/nonexistent_xyz

# 5) 关键页面冒烟（期望全 200）
for p in / /tokens /tokens/keys /prompts /collections /tokens/domain; do
  printf "%s " "$(curl -s -o /dev/null -w '%{http_code}' https://hao.bx9y.com.cn$p)"; echo "$p"
done

# 6) 状态口径哨兵（期望：只会打印 {'published'}）
#    刻意用断言而不是打印 —— 一旦有未发布档位漏到公开接口，这里必须**非零退出**。
#    这是「只有 published 对外可见」这条规则的回归哨兵。
curl -s "https://hao.bx9y.com.cn/api/token-deals?limit=200" | python3 -c "
import sys, json
states = {r['state'] for r in json.load(sys.stdin)['deals']}
print('  state 集合:', states)
assert states <= {'published'}, '⚠️ 公开接口出现了未发布档位！'
"
```

### 触及状态/迁移的版本：额外做「重启不回退」

改动过 `state` 回填逻辑的版本（`1.0.76` 起），部署后**连续重启 2–3 次**并比对分布，
确认人工档位（`offline` / `verified`）没有被回填改写：

```bash
# 在服务器上跑；三次输出必须完全一致
for i in 1 2 3; do
  docker compose restart favshub >/dev/null && sleep 14
  python3 -c "
import sqlite3; db=sqlite3.connect('data/favshub.db')
print('  ' + '  '.join('%s=%s' % r for r in db.execute(
  'SELECT state, COUNT(*) FROM token_deals GROUP BY state ORDER BY state')))"
done
```

> 1.0.78 上线时实测：重启 3 次分布均为 `deleted=5 invalid=10 pending=12 published=72 rejected=11`，
> 回填日志出现 4 次而结果不变 —— 幂等成立。

`public-field-matrix.mjs` 是**只读探针**，检查「公开出口 × 内部字段」全矩阵：
token_deals 列表/详情/SSR、prompts、collections、tags、token-keys。
它会把「跳过」单独计数——**跳过不等于通过**，看到跳过要查清原因（2026-10-31 加严：
非 200 或不可解析一律计失败，只有显式 `allowSkip` 才跳过）。

## 生产环境事实

- 服务器：3G RAM / 4 CPU，`/` 约 **9.4G 可用（87% 已用）** —— 磁盘偏紧，清理前先确认是否本项目的
  （本项目回滚档 9 个唯一镜像 ≈ 2.8GB；占大头的是其它项目：`rust:1-bookworm` 1.57G、
  `agentmemory/*` 约 5.6G）
- 可安全回收的：悬空镜像 4 个（690M）+ build cache 2.12G，命令
  `docker image prune -f && docker builder prune -f` —— **不会**删掉有标签的回滚档
- 数据库：`data/favshub.db` 4.3M / WAL 338K / 41 张表 / 空闲页 0（无需 VACUUM）
- 备份：每日 03:00 自动（`data/backups/auto-backup-*.db`），保留 7 份 ≈ 29M，
  今日备份 `PRAGMA integrity_check` = **ok**（已验可恢复）
- `dockerd` 走本机 mihomo 代理访问 ghcr.io（境内直连会卡死）
- 改 docker 代理配置会重启该机全部 20 个容器，非必要不要动
- 容器内 nginx 对 `/api/**` 加 `private, no-cache`，公开页面仍走 CDN 缓存
- 容器内 Node **v20.20.2**（满足 Nuxt 的 `^20.19.0`）；CI runner 用 Node 22（测试需要
  ≥22.6 的 `--experimental-strip-types`），两者分工不同、都不是笔误
