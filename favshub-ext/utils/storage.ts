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
 * 上一次快捷键自动注册的结果。
 *
 * 存在的理由：`commands.update()` 失败是**静默**的（浏览器只抛错，不告诉用户）。
 * 用户看到「未设置」时无从判断是「没跑」还是「跑了但被拒」——
 * 这正是本问题反复几轮才定位到的原因。把结果落盘并在设置页显示，
 * 让「没注册」变成一条可读的原因。
 */
export interface ShortcutSyncResult {
  /** 上次尝试时间（毫秒） */
  at: number;
  /** 成功写入的命令 */
  applied: string[];
  /** 被拒绝的命令及原因 */
  failed: { name: string; shortcut: string; error: string }[];
  /** 当前从浏览器读回的键位快照 */
  current: { name: string; shortcut: string }[];
}

export const shortcutSyncResultStorage = storage.defineItem<ShortcutSyncResult | null>('local:SHORTCUT_SYNC_RESULT', {
  fallback: null,
});
