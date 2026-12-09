import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from '#imports';

/**
 * `utils/shortcuts.ts` 的自动注册契约。
 *
 * 不能改坏的三件事：
 *   1. 空键位 → 填默认值（否则用户永远看到「未设置」）；
 *   2. 用户已设的键位 → 一个都不许动（`commands.update` 会覆盖用户偏好）；
 *   3. **幂等且可重试用** —— 早先「只跑一次」的标记曾把重试也挡住：
 *      第一次撞车失败后标记照样置 true，换键位后再也不生效（2026-12-09 实测）。
 */

interface FakeCommand {
  name?: string;
  shortcut?: string;
}

const { ensureDefaultShortcuts, DEFAULT_COMMAND_SHORTCUTS } = await import('@/utils/shortcuts');

function stubCommands(commands: FakeCommand[]): {
  getAll: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  reset: ReturnType<typeof vi.fn>;
} {
  const getAll = vi.fn(async () => commands);
  const update = vi.fn(async ({ name, shortcut }: { name: string; shortcut: string }) => {
    const target = commands.find(c => c.name === name);
    if (target) target.shortcut = shortcut;
  });
  const reset = vi.fn(async (name: string) => {
    const target = commands.find(c => c.name === name);
    if (target) target.shortcut = DEFAULT_COMMAND_SHORTCUTS[name]?.default || '';
  });
  Object.assign(browser.commands, { getAll, update, reset });
  return { getAll, update, reset };
}

beforeEach(() => {
  vi.restoreAllMocks();
  // Object.assign 是累加的：上一用例把 getAll/update 置 undefined 会残留，
  // 这里先把 commands 整体清掉，保证每个用例从干净状态开始。
  Object.assign(browser.commands, {
    getAll: undefined,
    update: undefined,
    reset: undefined,
  });
  // 隔离 chrome 全局：commandsApi() 会先看 chrome.commands 再看 browser.commands，
  // 测试里只 mock browser.commands，必须确保 chrome 那条路不抢先命中。
  vi.stubGlobal('chrome', undefined);
});

describe('ensureDefaultShortcuts', () => {
  it('空键位的命令会被填入默认值', async () => {
    const { update } = stubCommands([
      { name: 'open_side_panel', shortcut: '' },
      { name: '_execute_action', shortcut: '' },
    ]);

    const applied = await ensureDefaultShortcuts();

    expect(applied).toEqual(['open_side_panel', '_execute_action']);
    expect(update).toHaveBeenCalledWith({
      name: 'open_side_panel',
      shortcut: expect.stringMatching(/^(Alt\+Shift\+B|Command\+Shift\+B)$/),
    });
  });

  it('用户已设过键位的命令绝不被覆盖', async () => {
    const { update } = stubCommands([
      { name: 'open_side_panel', shortcut: 'Alt+Shift+K' },
      { name: '_execute_action', shortcut: '' },
    ]);

    await ensureDefaultShortcuts();

    // 只有空着的那个被写
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ name: '_execute_action', shortcut: expect.any(String) });
    // 用户的 Alt+Shift+K 原样保留
    expect(update).not.toHaveBeenCalledWith(expect.objectContaining({ name: 'open_side_panel' }));
  });

  it('未在默认表里的命令不动', async () => {
    const { update } = stubCommands([{ name: 'some_other_command', shortcut: '' }]);

    const applied = await ensureDefaultShortcuts();

    expect(applied).toEqual([]);
    expect(update).not.toHaveBeenCalled();
  });

  it('幂等：重复调用不会重复写已填好的命令', async () => {
    const { update } = stubCommands([
      { name: 'open_side_panel', shortcut: '' },
      { name: '_execute_action', shortcut: '' },
    ]);

    const first = await ensureDefaultShortcuts();
    expect(first).toHaveLength(2);
    expect(update).toHaveBeenCalledTimes(2);

    // 第二次：两条都已有键位 → 一次都不该再写
    const second = await ensureDefaultShortcuts();
    expect(second).toEqual([]);
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('首次失败后再次调用仍会重试（不被一次性标记挡住）', async () => {
    const commands: FakeCommand[] = [{ name: 'open_side_panel', shortcut: '' }];
    const getAll = vi.fn(async () => commands);
    // 第一次失败（模拟键位被占）
    let fail = true;
    const update = vi.fn(async ({ name, shortcut }: { name: string; shortcut: string }) => {
      if (fail) throw new Error('conflict');
      const t = commands.find(c => c.name === name);
      if (t) t.shortcut = shortcut;
    });
    Object.assign(browser.commands, { getAll, update });

    expect(await ensureDefaultShortcuts()).toEqual([]);

    // 冲突解除后重试应当成功 —— 这正是早先「只跑一次」坏掉的地方
    fail = false;
    expect(await ensureDefaultShortcuts()).toEqual(['open_side_panel']);
    expect(commands[0]!.shortcut).toBeTruthy();
  });

  it('update 抛错时跳过该命令，不影响其余命令', async () => {
    const commands: FakeCommand[] = [
      { name: 'open_side_panel', shortcut: '' },
      { name: '_execute_action', shortcut: '' },
    ];
    const getAll = vi.fn(async () => commands);
    const update = vi.fn(async ({ name, shortcut }: { name: string; shortcut: string }) => {
      // 模拟浏览器不允许改 `_execute_action`
      if (name === '_execute_action') throw new Error('not allowed');
      const t = commands.find(c => c.name === name);
      if (t) t.shortcut = shortcut;
    });
    Object.assign(browser.commands, { getAll, update });

    const applied = await ensureDefaultShortcuts();

    expect(applied).toEqual(['open_side_panel']);
  });

  it('commands API 缺失时静默返回空数组', async () => {
    // 两个来源都没有 update/reset → 判定为不可用
    Object.assign(browser.commands, { getAll: undefined, update: undefined, reset: undefined });
    vi.stubGlobal('chrome', undefined);

    await expect(ensureDefaultShortcuts()).resolves.toEqual([]);
  });

  it('只有 reset 没有 update 时，走 reset 兜底', async () => {
    const commands: FakeCommand[] = [{ name: 'open_side_panel', shortcut: '' }];
    const getAll = vi.fn(async () => commands);
    const update = undefined;
    const reset = vi.fn(async (name: string) => {
      const t = commands.find(c => c.name === name);
      if (t) t.shortcut = 'Alt+Shift+B';
    });
    Object.assign(browser.commands, { getAll, update, reset });

    const applied = await ensureDefaultShortcuts();

    expect(applied).toEqual(['open_side_panel']);
    expect(reset).toHaveBeenCalledWith('open_side_panel');
    expect(commands[0]!.shortcut).toBe('Alt+Shift+B');
  });
});

describe('DEFAULT_COMMAND_SHORTCUTS', () => {
  it('两个命令各有一套默认键位，且互不冲突', () => {
    const panel = DEFAULT_COMMAND_SHORTCUTS.open_side_panel!;
    const activate = DEFAULT_COMMAND_SHORTCUTS._execute_action!;
    expect(panel.default).not.toBe(activate.default);
    expect(panel.mac).not.toBe(activate.mac);
  });

  it('侧边栏默认键位不是 Alt+B（会与本机其他扩展/旧版打包 FavsHub 撞车）', () => {
    expect(DEFAULT_COMMAND_SHORTCUTS.open_side_panel?.default).not.toBe('Alt+B');
  });
});