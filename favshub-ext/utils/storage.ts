import { storage } from '#imports';

export type AppLanguage = 'zh' | 'en';

export const baseUrlStorage = storage.defineItem<string>('local:BASE_URL', {
  fallback: '',
});

export const tokenStorage = storage.defineItem<string>('local:TOKEN', {
  fallback: '',
});

export const languageStorage = storage.defineItem<AppLanguage>('local:LANGUAGE', {
  fallback: 'zh',
});

// FavsHub 用户信息
export const userInfoStorage = storage.defineItem<{ id: number; username: string; email?: string; is_admin?: boolean } | null>('local:USER_INFO', {
  fallback: null,
});

// 书签同步快照（用于增量下载的三次 diff）
export interface SyncSnapshotBookmark {
  key: string;    // "${container}/${relativePath}/${url}"
  title: string;
}

export interface SyncSnapshotFolder {
  key: string;    // "${container}/${relativePath}"
}

export interface SyncSnapshot {
  bookmarks: SyncSnapshotBookmark[];
  folders: SyncSnapshotFolder[];
  timestamp: number;
}

export const syncSnapshotStorage = storage.defineItem<SyncSnapshot | null>('local:SYNC_SNAPSHOT', {
  fallback: null,
});

export const lastSyncTimestampStorage = storage.defineItem<number>('local:LAST_SYNC_TIMESTAMP', {
  fallback: 0,
});

// 悬浮球开关（默认开启）
export const enableFloatingBallStorage = storage.defineItem<boolean>('local:ENABLE_FLOATING_BALL', {
  fallback: true,
});

/**
 * 快捷键是否已由扩展自动填过默认值。
 *
 * Chrome 的 `suggested_key` **只是建议**，不会自动注册 —— 用户在
 * chrome://extensions/shortcuts 看到的一直是「未设置」。要真正生效必须由扩展
 * 主动调 `chrome.commands.update()`。
 *
 * 但 `commands.update()` 会**覆盖用户自己设的快捷键**。所以只在「当前为空」
 * （即用户从未设过）时写入默认值，且只做一次（此标记）——
 * 之后用户自己改了就绝不再动（2026-12-09 用户反馈「缺少默认快捷方式，没有自动注册」）。
 */
export const shortcutsInitializedStorage = storage.defineItem<boolean>('local:SHORTCUTS_INITIALIZED', {
  fallback: false,
});
