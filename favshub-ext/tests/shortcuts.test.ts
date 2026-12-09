import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `utils/shortcuts.ts` 的自动注册契约。
 *
 * 这三条是它存在的全部理由，也是唯一不能改坏的三件事：
 *   1. 空键位 → 填默认值（否则用户永远看到「未设置」）；
 *   2. 用户已设的键位 → 一个都不许动（`commands.update` 会覆盖用户偏好）；
 *   3. 只跑一次（`shortcutsInitializedStorage` 标记），之后不再尝试。
 */

const initialized = { value: false };

vi.mock('@/utils/storage', () => ({
  shortcutsInitializedStorage: {
    getValue: vi.fn(async () => initialized.value),
    setValue: vi.fn(async (v: boolean) => { initialized.value = v; }),
  },
}));

const { ensureDefaultShortcuts, resetShortcutsInitialized, DEFAULT_COMMAND_SHORTCUTS } = await import('@/utils/shortcuts');

interface FakeCommand {
  name?: string;
  shortcut?: string;
}

function stubCommands(commands: FakeCommand[]): {
  getAll: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
} {
  const getAll = vi.fn(async () => commands);
  const update = vi.fn(async ({ name, shortcut }: { name: string; shortcut: string }) => {
    const target = commands.find(c => c.name === name);
    if (target) target.shortcut = shortcut;
  });
  Object.assign(browser.commands, { getAll, update });
  return { getAll, update };
}

beforeEach(async () => {
  initialized.value = false;
  await resetShortcutsInitialized();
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

  it('已初始化过则直接返回，不再尝试写入', async () => {
    const { getAll, update } = stubCommands([{ name: 'open_side_panel', shortcut: '' }]);
    initialized.value = true;

    const applied = await ensureDefaultShortcuts();

    expect(applied).toEqual([]);
    expect(getAll).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('update 抛错时跳过该命令，不影响其余命令与初始化标记', async () => {
    const commands: FakeCommand[] = [
      { name: 'open_side_panel', shortcut: '' },
      { name: '_execute_action', shortcut: '' },
    ];
    const getAll = vi.fn(async () => commands);
    const update = vi.fn(async ({ name }: { name: string }) => {
      // 模拟浏览器不允许改 `_execute_action`
      if (name === '_execute_action') throw new Error('not allowed');
    });
    Object.assign(browser.commands, { getAll, update });

    const applied = await ensureDefaultShortcuts();

    expect(applied).toEqual(['open_side_panel']);
    // 即使有失败，也要打上标记，避免每次启动重试
    expect(initialized.value).toBe(true);
  });

  it('commands API 缺失时静默返回空数组', async () => {
    Object.assign(browser.commands, { getAll: undefined, update: undefined });

    const applied = await ensureDefaultShortcuts();

    expect(applied).toEqual([]);
    expect(initialized.value).toBe(true);
  });
});

describe('DEFAULT_COMMAND_SHORTCUTS', () => {
  it('两个命令各有一套默认键位，且互不冲突', () => {
    const panel = DEFAULT_COMMAND_SHORTCUTS.open_side_panel!;
    const activate = DEFAULT_COMMAND_SHORTCUTS._execute_action!;
    expect(panel.default).not.toBe(activate.default);
    expect(panel.mac).not.toBe(activate.mac);
  });
});