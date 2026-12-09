import { shortcutSyncResultStorage } from '@/utils/storage';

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
interface CommandsApi {
  getAll: () => Promise<CommandInfo[]>;
  /** Chrome 110+ / Edge 提供；老浏览器没有 */
  update?: (details: { name: string; shortcut: string }) => Promise<void>;
  /** 把命令重置回 manifest 声明的 suggested_key（同样非所有版本都有） */
  reset?: (name: string) => Promise<void>;
}

/**
 * 取 commands API。
 *
 * ⚠️ 必须**同时看三个来源**：
 *   1. WXT 导入的 `browser`（`#imports`）—— 生产与测试都用它；
 *   2. `globalThis.chrome` —— Chromium 原生命名空间，`commands.update` 只保证在这里；
 *   3. `globalThis.browser` —— Firefox / polyfill 环境。
 *
 * 早先只查 `browser.commands` 且要求 `update` 存在 → 直接返回 null →
 * 永远报「commands API unavailable」（2026-12-09 实测）。WXT 的类型定义里
 * 根本没有 `commands.update`，所以「类型里没有」≠「运行时没有」。
 */
function commandsApi(): (CommandsApi & { source: string }) | null {
  const candidates: [string, unknown][] = [
    ['wxt-browser', (browser as any)?.commands],
    ['chrome', (globalThis as any).chrome?.commands],
    ['global-browser', (globalThis as any).browser?.commands],
  ];
  for (const [source, raw] of candidates) {
    const api = raw as Partial<CommandsApi> | undefined;
    if (!api?.getAll) continue;
    if (!api.update && !api.reset) continue;
    return {
      getAll: api.getAll.bind(api),
      update: api.update?.bind(api),
      reset: api.reset?.bind(api),
      source,
    };
  }
  return null;
}

function isMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
}

/**
 * 为「当前为空」的命令填入默认快捷键。
 *
 * ## 为什么不再「只跑一次」
 *
 * 早先版本用一个 `SHORTCUTS_INITIALIZED` 标记保证只执行一次，结果适得其反：
 * 第一次运行时用的还是撞车的旧键位，`commands.update()` 失败、只写上了
 * `_execute_action`，却照样把标记置成 true —— 之后换成 `Alt+Shift+B` 也再不会重试，
 * 用户界面永远停在「未设置」（2026-12-09 实测）。
 *
 * 正确的不变量是「**只填空位，不覆盖已设**」，这一条本身就足以保护用户偏好。
 * 因此每次调用都可以安全执行（幂等），不需要额外的一次性锁：
 *
 *   - 已设置（含用户自定义）→ `continue`，一个都不动；
 *   - 仍为空 → 尝试填默认值，失败也无害，下次再来。
 *
 * @returns 本次被成功写入的命令名列表（便于日志/测试/设置页反馈）
 */
export async function ensureDefaultShortcuts(): Promise<string[]> {
  const applied: string[] = [];
  const failed: { name: string; shortcut: string; error: string }[] = [];
  let snapshot: { name: string; shortcut: string }[] = [];
  const api = commandsApi();

  if (api) {
    try {
      const commands = await api.getAll();
      snapshot = commands
        .filter((c): c is { name: string; shortcut?: string } => typeof c.name === 'string')
        .map(c => ({ name: c.name, shortcut: c.shortcut || '' }));

      for (const cmd of commands) {
        const name = cmd.name;
        if (!name) continue;
        // 只要已经有键位（浏览器填的或用户自定义的）→ 一律不动
        if (cmd.shortcut) continue;
        const preset = DEFAULT_COMMAND_SHORTCUTS[name];
        if (!preset) continue;

        const shortcut = isMac() ? (preset.mac ?? preset.default) : preset.default;
        try {
          if (api.update) {
            await api.update({ name, shortcut });
          } else if (api.reset) {
            // 没有 update 时用 reset：把命令重置回 manifest 声明的 suggested_key。
            // 这条路能绕开「浏览器只在首次安装时应用建议键」的限制，
            // 但要求 manifest 里的 suggested_key 就是我们要的键位。
            await api.reset(name);
          } else {
            throw new Error('neither update nor reset available');
          }
          applied.push(name);
        } catch (error) {
          // 浏览器拒绝写入（键位被其他扩展占用、或该命令不许改）→ 记下原因
          failed.push({ name, shortcut, error: error instanceof Error ? error.message : String(error) });
        }
      }
    } catch (error) {
      failed.push({ name: '*', shortcut: '', error: error instanceof Error ? error.message : String(error) });
    }
  } else {
    failed.push({ name: '*', shortcut: '', error: 'commands API unavailable (no update/reset)' });
  }

  // 落盘结果供设置页显示 —— 静默失败是本问题最难查的地方，必须留痕
  try {
    await shortcutSyncResultStorage.setValue({
      at: Date.now(),
      applied,
      failed,
      current: snapshot,
    });
  } catch { /* 存储异常不影响注册本身 */ }

  return applied;
}