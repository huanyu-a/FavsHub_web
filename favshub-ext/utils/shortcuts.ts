import { shortcutsInitializedStorage } from '@/utils/storage';

/**
 * 快捷键兜底注册。
 *
 * ## 浏览器到底怎么处理 suggested_key
 *
 * **会**自动应用，但有前提：`manifest.commands.*.suggested_key` 在扩展首次安装时，
 * 若该键位没被别的扩展占用，浏览器会直接写进快捷键设置。本机实测旁证：
 * Kimi 的 `Ctrl+Shift+K`、FeHelper 的 `Alt+Shift+J`、GoFullPage 的 `Alt+Shift+P`
 * 都是各自 manifest 的 suggested_key，且都已生效。
 *
 * ## 那为什么还需要这个文件
 *
 * 两种「建议键没落地」的真实情形，manifest 层面救不了：
 *
 *   1. **键位被占用**：两个扩展建议同一个组合时，浏览器判定冲突、**双方都不给**
 *      （本机 2026-12-09 实测：旧版打包 FavsHub v2.1.1 也建议 Alt+B → 双双「未设置」）。
 *      换一个空闲键位能解决，但若用户机器上又撞了别的扩展，仍会空着。
 *   2. **用户手动清空过**：清空后 manifest 不会重填。
 *
 * 这里用 `commands.update()` 兜这两种情况。它**只填当前为空**的命令，
 * 且只跑一次（`shortcutsInitializedStorage`），绝不覆盖用户自己设的键位。
 *
 * ## 键位选择依据
 *
 * 本机 Edge 已装扩展的占用扫描（2026-12-09）：
 *   Alt+B ← 旧版 FavsHub v2.1.1（冲突源，不能用）
 *   Ctrl+Shift+K ← Kimi ／ Alt+Shift+J ← FeHelper ／ Alt+Shift+P ← GoFullPage
 *   Ctrl+Shift+S ← SelectorsHub ／ Alt+Shift+S,M ← Stylebot ／ Alt+P ← PhotoShow
 *   Ctrl+Shift+F ← OneNav
 *   → `Alt+Shift+B`（侧边栏）与 `Ctrl+Shift+Y`（激活）均空闲。
 */

/**
 * 各命令的默认键位（mac 单独一份）。
 *
 * 选择依据（2026-12-09 实测本机 Edge 已装扩展的键位占用）：
 *   — Alt+B 被**旧版打包 FavsHub v2.1.1** 同时建议 → 浏览器判定冲突，两个都不给，
 *     快捷键页双双显示「未设置」。同一个键位不要再用。
 *   — 已占用：Kimi Ctrl+Shift+K、FeHelper Alt+Shift+J、GoFullPage Alt+Shift+P、
 *     SelectorsHub Ctrl+Shift+S、Stylebot Alt+Shift+S/M、PhotoShow Alt+P、OneNav Ctrl+Shift+F。
 *   — `Alt+Shift+B` 与 `Ctrl+Shift+Y` 在上述扫描里均空闲。
 */
export const DEFAULT_COMMAND_SHORTCUTS: Record<string, { default: string; mac?: string }> = {
  open_side_panel: { default: 'Alt+Shift+B', mac: 'Command+Shift+B' },
  _execute_action: { default: 'Ctrl+Shift+Y', mac: 'Command+Shift+Y' },
};

interface CommandInfo {
  name?: string;
  shortcut?: string;
}

/**
 * `commands.update` 是 Chrome/Edge 提供的能力，WXT 的 `browser` 类型里没有声明
 * （它跟的是 webextension-polyfill，`update` 不在其类型面内）。
 * 这里局部声明一个窄类型，避免 `any` 逃逸到调用方。
 */
interface CommandsWithUpdate {
  getAll: () => Promise<CommandInfo[]>;
  update: (details: { name: string; shortcut: string }) => Promise<void>;
}

function commandsApi(): CommandsWithUpdate | null {
  const api = browser.commands as unknown as Partial<CommandsWithUpdate> | undefined;
  if (!api?.getAll || !api?.update) return null;
  return api as CommandsWithUpdate;
}

function isMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
}

/**
 * 一次性为「尚未设置」的命令填入默认快捷键。
 *
 * @returns 被成功写入的命令名列表（便于日志/测试）
 */
export async function ensureDefaultShortcuts(): Promise<string[]> {
  // 已初始化过 → 用户可能自己改过快捷键，绝不覆盖
  if (await shortcutsInitializedStorage.getValue()) return [];

  const applied: string[] = [];
  const api = commandsApi();

  if (api) {
    try {
      const commands = await api.getAll();
      for (const cmd of commands) {
        const name = cmd.name;
        if (!name) continue;
        // 用户已经设过 → 不动
        if (cmd.shortcut) continue;
        const preset = DEFAULT_COMMAND_SHORTCUTS[name];
        if (!preset) continue;

        const shortcut = isMac() ? (preset.mac ?? preset.default) : preset.default;
        try {
          await api.update({ name, shortcut });
          applied.push(name);
        } catch {
          // 该命令不允许被 update（部分浏览器保留 `_execute_action`）→ 跳过
        }
      }
    } catch {
      // commands API 不可用 → 静默
    }
  }

  // 标记已初始化：即使本次什么都没写上，也别在每次启动时反复尝试
  await shortcutsInitializedStorage.setValue(true);
  return applied;
}

/**
 * 重置「已初始化」标记 —— 供设置页「恢复默认快捷键」使用。
 * 重置后立刻再调 `ensureDefaultShortcuts()` 会把空着的命令重新填上默认值。
 */
export async function resetShortcutsInitialized(): Promise<void> {
  await shortcutsInitializedStorage.setValue(false);
}