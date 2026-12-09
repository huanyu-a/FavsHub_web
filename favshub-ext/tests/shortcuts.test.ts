import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from '#imports';

/**
 * `utils/shortcuts.ts` 的契约。
 *
 * 关键背景：**Chromium 不支持程序化设置快捷键**。
 * 运行时探测（Edge 158）显示 `chrome.commands` / `browser.commands` 都只有 `getAll`；
 * `commands.update()` / `commands.reset()` 是 Firefox 专有。所以这个模块：
 *
 *   1. 只**读**实际键位（`readActualShortcuts`），供设置页展示；
 *   2. 默认键位表就是 manifest 的 `suggested_key`，一致性由测试锁定；
 *   3. 侧边栏命令名必须带 `_v2` —— Chromium 只在命令「首次出现」时应用
 *      suggested_key，沿用旧名改键位不会重新应用（实测证据见下）。
 */

const { readActualShortcuts, shortcutOf, DEFAULT_COMMAND_SHORTCUTS, SIDE_PANEL_COMMAND } = await import('@/utils/shortcuts');

interface FakeCommand {
  name?: string;
  shortcut?: string;
}

function stubCommands(commands: FakeCommand[]) {
  const getAll = vi.fn(async () => commands);
  Object.assign(browser.commands, { getAll });
  return { getAll };
}

beforeEach(() => {
  vi.restoreAllMocks();
  Object.assign(browser.commands, { getAll: undefined });
});

describe('readActualShortcuts', () => {
  it('读取浏览器实际分配的键位', async () => {
    stubCommands([
      { name: 'open_side_panel_v2', shortcut: 'Alt+Shift+B' },
      { name: '_execute_action', shortcut: 'Ctrl+Shift+Y' },
    ]);

    const states = await readActualShortcuts();

    expect(states).toEqual([
      { name: 'open_side_panel_v2', shortcut: 'Alt+Shift+B' },
      { name: '_execute_action', shortcut: 'Ctrl+Shift+Y' },
    ]);
  });

  it('未分配键位的命令返回空串（不是省略该命令）', async () => {
    stubCommands([{ name: 'open_side_panel_v2', shortcut: '' }]);

    const states = await readActualShortcuts();

    expect(states).toEqual([{ name: 'open_side_panel_v2', shortcut: '' }]);
    expect(shortcutOf(states, 'open_side_panel_v2')).toBe('');
  });

  it('跳过没有 name 的脏数据', async () => {
    stubCommands([{ shortcut: 'Alt+X' }, { name: 'open_side_panel_v2', shortcut: 'Alt+Shift+B' }]);

    const states = await readActualShortcuts();

    expect(states).toHaveLength(1);
    expect(states[0]!.name).toBe('open_side_panel_v2');
  });

  it('commands API 缺失时返回空数组，不抛错', async () => {
    Object.assign(browser.commands, { getAll: undefined });

    await expect(readActualShortcuts()).resolves.toEqual([]);
  });
});

describe('shortcutOf', () => {
  it('命中返回键位，未命中返回空串', () => {
    const states = [{ name: 'a', shortcut: 'Alt+1' }];
    expect(shortcutOf(states, 'a')).toBe('Alt+1');
    expect(shortcutOf(states, 'b')).toBe('');
  });
});

describe('默认键位表', () => {
  it('侧边栏命令名必须是新的（_v2）—— 沿用旧名 Chromium 不会重新应用 suggested_key', () => {
    expect(SIDE_PANEL_COMMAND).toBe('open_side_panel_v2');
    expect(SIDE_PANEL_COMMAND).not.toBe('open_side_panel');
  });

  it('侧边栏默认键位不是 Alt+B（本机打包版 FavsHub 2.1.1 已占用且 was_assigned:true）', () => {
    expect(DEFAULT_COMMAND_SHORTCUTS[SIDE_PANEL_COMMAND]?.default).not.toBe('Alt+B');
  });

  it('两个命令的默认键位互不冲突（default 与 mac 各自都不同）', () => {
    const panel = DEFAULT_COMMAND_SHORTCUTS[SIDE_PANEL_COMMAND]!;
    const activate = DEFAULT_COMMAND_SHORTCUTS._execute_action!;
    expect(panel.default).not.toBe(activate.default);
    expect(panel.mac).not.toBe(activate.mac);
  });

  it('每个默认键位都含 Ctrl/Alt/Command 修饰键（Shift 单独不算合法加速键）', () => {
    for (const preset of Object.values(DEFAULT_COMMAND_SHORTCUTS)) {
      for (const combo of [preset.default, preset.mac].filter(Boolean) as string[]) {
        expect(combo).toMatch(/(Ctrl|Alt|Command)\+/);
      }
    }
  });
});