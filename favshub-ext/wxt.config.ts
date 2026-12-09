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
      open_side_panel: {
        // 不用 Alt+B：旧版打包 FavsHub v2.1.1 同样建议 Alt+B，
        // 两个扩展撞键位时浏览器判定冲突 → 双双「未设置」（2026-12-09 实测）。
        suggested_key: { default: 'Alt+Shift+B', mac: 'Command+Shift+B' },
        description: '打开侧边栏',
      },
      // 「激活扩展」是浏览器为 action 自动生成的命令（快捷键页显示为
      // "Activate the extension"）。它**可以**在这里声明建议键 ——
      // 不声明的话该命令永远显示「未设置」。名称 `_execute_action` 是保留名
      // （只能绑到 action 本身），但声明它的键位是允许的。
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
