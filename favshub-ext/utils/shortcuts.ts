/**
 * 快捷键：默认键位表 + 读取实际值。
 *
 * ## 关键事实（2026-12-09 实测定论，别再走回头路）
 *
 * **Chromium 系（Chrome / Edge）不提供任何「程序化设置快捷键」的 API。**
 * 运行时探测 `chrome.commands` 与 `browser.commands`，两边的可用方法都只有
 * 一个 `getAll`；`commands.update()` 与 `commands.reset()` 是 **Firefox 专有**，
 * Chromium 从未实现。Chrome 官方文档写得很明确：快捷键由**用户**在
 * `chrome://extensions/shortcuts` 界面里自行设置。
 *
 * 因此本文件**不再尝试**任何 `update`/`reset` 调用 —— 之前那套兜底注册在
 * Chromium 上永远返回「API 不可用」，只会造成假象。
 *
 * ## 那扩展还能做什么
 *
 * 只有一件事：**在 manifest 里声明 `suggested_key`**，由浏览器在
 * 「命令首次出现」时自动填入。
 *
 * 实测证据（读 Edge 的 Secure Preferences）：
 *   - `_execute_action`（本版**新增**的命令）→ `was_assigned: true` ✅ 自动填上了
 *   - `open_side_panel`（**早已存在**的命令，只改了 suggested_key）→ 无 `was_assigned` ❌
 *
 * 结论：**改一个已存在命令的 suggested_key，浏览器不会重新应用**。
 * 要让新键位生效，只能让命令名也是新的 —— 这就是 `open_side_panel_v2` 的由来。
 * 代价是旧命令的存储记录变成孤儿（无害），收益是键位能确定地落地。
 *
 * ## 兜底
 *
 * 若自动填入仍失败（键位被别的扩展占用等），设置页会显示「未设置」并引导用户
 * 到浏览器的快捷键设置页手动指定 —— 这是 Chromium 上唯一的路。
 */

/** 各命令的默认键位（mac 单独一份）。命令名必须与 manifest 一致。 */
export const DEFAULT_COMMAND_SHORTCUTS: Record<string, { default: string; mac?: string }> = {
  // 不用 Alt+B：本机另一个打包版 FavsHub(2.1.1) 也建议 Alt+B，
  // 撞车时浏览器判定冲突、双方都不给（Secure Preferences 里它 was_assigned:true）。
  open_side_panel_v2: { default: 'Alt+Shift+B', mac: 'Command+Shift+B' },
  _execute_action: { default: 'Ctrl+Shift+Y', mac: 'Command+Shift+Y' },
};

/** manifest 里声明的命令名（背景脚本监听时比对用） */
export const SIDE_PANEL_COMMAND = 'open_side_panel_v2';

export interface ShortcutState {
  name: string;
  shortcut: string;
}

interface CommandInfo {
  name?: string;
  shortcut?: string;
}

/**
 * 读取浏览器当前的快捷键实际值。
 *
 * 这是 Chromium 上唯一可用的 commands 能力（`getAll`）。
 * 返回空串表示该命令未分配键位。
 */
export async function readActualShortcuts(): Promise<ShortcutState[]> {
  try {
    const api = (browser as any)?.commands ?? (globalThis as any).chrome?.commands;
    if (!api?.getAll) return [];
    const commands = (await api.getAll()) as CommandInfo[];
    return commands
      .filter((c): c is { name: string; shortcut?: string } => typeof c.name === 'string')
      .map(c => ({ name: c.name, shortcut: c.shortcut || '' }));
  } catch {
    return [];
  }
}

/** 从实际值里取某个命令的键位；未设置返回空串 */
export function shortcutOf(states: ShortcutState[], name: string): string {
  return states.find(s => s.name === name)?.shortcut || '';
}

/**
 * 打开浏览器的扩展快捷键设置页。
 *
 * Chromium 不允许扩展直接改快捷键，只能把用户送过去手动设置。
 * `tabs.create` 打开 `chrome://` 系 URL 可能被拒绝，失败时由调用方提示用户手动输入地址。
 *
 * @returns 是否成功打开
 */
export async function openShortcutSettingsPage(): Promise<boolean> {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isEdge = /Edg\//.test(ua);
  const url = isEdge ? 'edge://extensions/shortcuts' : 'chrome://extensions/shortcuts';
  try {
    await browser.tabs.create({ url });
    return true;
  } catch {
    return false;
  }
}