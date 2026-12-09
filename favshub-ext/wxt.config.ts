import { defineConfig } from 'wxt';
// import vue from '@vitejs/plugin-vue'
import AutoImport from 'unplugin-auto-import/vite'
import { NaiveUiResolver } from 'unplugin-vue-components/resolvers'
import Components from 'unplugin-vue-components/vite'
import tailwindcss from '@tailwindcss/vite'

// See https://wxt.dev/api/config.html
export default defineConfig({
  manifest: {
    name: 'FavsHub-Ext',
    permissions: ['storage', 'tabs', 'contextMenus', 'notifications', 'bookmarks', 'sidePanel', 'commands', 'favicon', 'history', 'scripting'],
    // 收窄 host 权限：https 全站（书签站点均为 https）+ 本地开发 http
    // 明文 http://*/* 无必要，且会放大 <all_urls> 注入面的审查风险
    host_permissions: ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*'],
    // sidePanel API 需要 Chromium 114+，旧浏览器不声明会出现功能残缺
    minimum_chrome_version: '114',
    side_panel: {
      default_path: 'popup.html',
    },
    commands: {
      // ⚠️ 命令名必须是**新的**（`_v2`）：
      // Chromium 只在「命令首次出现」时应用 suggested_key。旧名 `open_side_panel`
      // 早已存在于历史版本，改它的 suggested_key 浏览器不会重新应用
      // （2026-12-09 实测：Edge Secure Preferences 里 `_execute_action` 是新增命令
      //   → was_assigned:true；旧名 open_side_panel 改了键位 → 仍无 was_assigned）。
      open_side_panel_v2: {
        suggested_key: { default: 'Alt+Shift+B', mac: 'Command+Shift+B' },
        description: '打开侧边栏',
      },
      // 「激活扩展」是浏览器为 action 自动生成的命令（快捷键页显示为
      // "Activate the extension"）。声明它的键位是允许的，且因为是新增命令，
      // 浏览器会应用建议键（实测 was_assigned:true）。
      _execute_action: {
        suggested_key: { default: 'Ctrl+Shift+Y', mac: 'Command+Shift+Y' },
      },
    },
  },
  vite: () => ({
    plugins: [
      //vue(),
      tailwindcss(),
      AutoImport({
        imports: [
          'vue',
          {
            'naive-ui': [
              'useDialog',
              'useMessage',
              'useNotification',
              'useLoadingBar'
            ]
          }
        ]
      }),
      Components({
        resolvers: [NaiveUiResolver()]
      })
    ],
  }),
  modules: ['@wxt-dev/module-vue'],
});
