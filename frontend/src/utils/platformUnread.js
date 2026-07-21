/**
 * 平台未读状态中心（前端全局单例）
 *
 * 【用途】
 * 统一管理各社交平台（WhatsApp、Facebook 等）的未读消息状态，供首页左侧平台菜单显示红点。
 * 底层仍保存每个会话的未读条数（count）和 show_badge，但首页只展示「平台是否有未读」（dot），不显示数字。
 *
 * 【全局含义】
 * 非 Pinia/Vuex，也非 window 变量；而是 ES Module 单例，模块内 sessionUnreadMap、platformHasUnread
 * 在应用运行期间全应用共享，多处写入、一处读取。
 *
 * 【数据结构】
 * - sessionUnreadMap: { cardId → { platformId, platformDb, count, showBadge } }  会话级明细
 * - platformHasUnread: { whatsApp: true, faceBook: false, ... }                 平台级展示（Index.vue 用）
 *
 * 【未读判定】（与 AsideCard.vue 一致）
 * 单会话有未读 ⇔ count > 0 或 showBadge === true
 * 平台有未读   ⇔ 该平台任一会话满足上述条件
 *
 * 【数据流 / 三处写入】
 *
 *   1. 登录初始化（Index.vue onMounted）
 *      loadAllPlatforms(accountId)
 *        → 并行拉取各平台 getSessions
 *        → syncPlatformSessions 写入全局
 *        → emitChange → Index 订阅刷新红点
 *
 *   2. 进入平台页 / 会话列表刷新（AsideCard.vue getAllSessions）
 *      syncPlatformSessions(platformDb, mergedList)
 *        → 仅覆盖该平台会话，不影响其他平台
 *        → 重算 platformHasUnread[platformId]
 *
 *   3. 实时通知（initPlatformUnreadIpc，只注册一次）
 *      notify-online       → patchSession({ cardId, platform, count })
 *      new-message-notify  → patchSession({ cardId, platform, showBadge: true })
 *
 * 【读取方】
 * - Index.vue: subscribePlatformUnreadChange → syncMenuHasUnreadFromGlobal → el-badge is-dot
 * - 调试: getPlatformHasUnread()
 *
 * 【相关文件】
 * - frontend/src/views/home/Index.vue          订阅并渲染平台红点
 * - frontend/src/views/platform/AsideCard.vue    getAllSessions / 选中会话时同步
 * - electron/bootstrap/register-window-ready-ipc.js  notify-online、new-message-notify 主进程入口
 */
import { ipc } from '@/utils/ipcRenderer';

/** 数据库 cards.platform 字段值 */
export const PLATFORM_DB_NAMES = [
  'WhatsApp',
  'FaceBook',
  'Zalo',
  'Telegram',
  'TelegramK',
  'Browser',
  'TikTok',
  'X',
  'Messenger',
  'Instagram',
  'Line',
];

const DB_TO_ROUTE_ID = {
  WhatsApp: 'whatsApp',
  FaceBook: 'faceBook',
  Zalo: 'zalo',
  Telegram: 'telegram',
  TelegramK: 'telegramK',
  Browser: 'browser',
  TikTok: 'tikTok',
  X: 'x',
  Messenger: 'messenger',
  Instagram: 'instagram',
  Line: 'line',
};

const ROUTE_IDS = new Set(Object.values(DB_TO_ROUTE_ID));

/** @type {Record<string, { platformId: string, platformDb: string, count: number, showBadge: boolean }>} */
const sessionUnreadMap = {};

/** @type {Record<string, boolean>} */
const platformHasUnread = {};

const listeners = new Set();
let ipcInitialized = false;

/** 将数据库/路由中的平台名统一转为前端菜单 id（如 WhatsApp → whatsApp） */
export function normalizePlatformId(platform) {
  const key = String(platform || '').trim();
  if (!key) return '';
  if (DB_TO_ROUTE_ID[key]) return DB_TO_ROUTE_ID[key];
  if (ROUTE_IDS.has(key)) return key;
  return key.charAt(0).toLowerCase() + key.slice(1);
}

/** 判断单个会话是否有未读：未读数 > 0 或 showBadge 为 true */
function sessionHasUnread(entry) {
  return (entry.count > 0) || entry.showBadge === true;
}

/** 通知所有订阅者平台未读状态已变化（Index.vue 据此刷新红点） */
function emitChange() {
  const snapshot = getPlatformHasUnread();
  listeners.forEach((callback) => {
    try {
      callback(snapshot);
    } catch (error) {
      console.error('[platformUnread] listener error:', error);
    }
  });
}

/** 根据 sessionUnreadMap 重算指定平台是否有未读，写入 platformHasUnread */
function recomputePlatformHasUnread(platformId) {
  if (!platformId) return;
  let hasUnread = false;
  for (const entry of Object.values(sessionUnreadMap)) {
    if (entry.platformId === platformId && sessionHasUnread(entry)) {
      hasUnread = true;
      break;
    }
  }
  platformHasUnread[platformId] = hasUnread;
}

/** 将 DB/列表中的一条会话记录转为内部统一格式（cardId、platformId、count、showBadge） */
function normalizeSessionRow(card, platformDb) {
  const cardId = String(card?.card_id || card?.cardId || '').trim();
  if (!cardId) return null;

  const platformDbName = String(platformDb || card?.platform || '').trim();
  const platformId = normalizePlatformId(platformDbName);
  if (!platformId) return null;

  return {
    cardId,
    platformId,
    platformDb: platformDbName,
    count: Number(card?.unread_count ?? card?.unreadCount ?? 0) || 0,
    showBadge: String(card?.show_badge ?? card?.showBadge ?? 'false') === 'true',
  };
}

/** 获取当前各平台是否有未读的快照（只读，返回副本，供 Index 渲染或调试） */
export function getPlatformHasUnread() {
  return { ...platformHasUnread };
}

/**
 * 订阅平台未读变化；注册时立即回调一次当前状态。
 * @returns 取消订阅函数
 */
export function subscribePlatformUnreadChange(callback) {
  listeners.add(callback);
  callback(getPlatformHasUnread());
  return () => listeners.delete(callback);
}

/**
 * 用某平台完整会话列表刷新全局未读（仅覆盖该平台，不影响其他平台）。
 * AsideCard getAllSessions 成功后调用；silent 为 true 时不立即通知订阅者（批量加载时用）。
 */
export function syncPlatformSessions(platformDb, sessions, options = {}) {
  const { silent = false } = options;
  const platformId = normalizePlatformId(platformDb);
  if (!platformId) return;

  Object.keys(sessionUnreadMap).forEach((cardId) => {
    if (sessionUnreadMap[cardId]?.platformId === platformId) {
      delete sessionUnreadMap[cardId];
    }
  });

  (Array.isArray(sessions) ? sessions : []).forEach((card) => {
    const row = normalizeSessionRow(card, platformDb);
    if (!row) return;
    sessionUnreadMap[row.cardId] = {
      platformId: row.platformId,
      platformDb: row.platformDb,
      count: row.count,
      showBadge: row.showBadge,
    };
  });

  recomputePlatformHasUnread(platformId);
  if (!silent) emitChange();
}

/**
 * 增量更新单个会话的未读状态（count / showBadge 可只传其一，未传的保留原值）。
 * notify-online、选中会话、休眠会话等场景调用。
 */
export function patchSession({ cardId, platform, count, showBadge }) {
  const id = String(cardId || '').trim();
  if (!id) return;

  const platformDb = String(platform || sessionUnreadMap[id]?.platformDb || '').trim();
  const platformId = normalizePlatformId(platformDb || sessionUnreadMap[id]?.platformId);
  if (!platformId) return;

  const prev = sessionUnreadMap[id] || {
    platformId,
    platformDb: platformDb || platformId,
    count: 0,
    showBadge: false,
  };

  sessionUnreadMap[id] = {
    platformId,
    platformDb: platformDb || prev.platformDb,
    count: count !== undefined ? (Number(count) || 0) : prev.count,
    showBadge: showBadge !== undefined ? !!showBadge : prev.showBadge,
  };

  recomputePlatformHasUnread(platformId);
  emitChange();
}

/** 清空全部会话与平台未读状态；退出登录时调用 */
export function resetPlatformUnread() {
  Object.keys(sessionUnreadMap).forEach((key) => delete sessionUnreadMap[key]);
  Object.keys(platformHasUnread).forEach((key) => delete platformHasUnread[key]);
  emitChange();
}

/** 登录时并行拉取所有平台会话列表，初始化全局未读状态 */
export async function loadAllPlatforms(accountId) {
  const tasks = PLATFORM_DB_NAMES.map(async (platformDb) => {
    try {
      const res = await ipc.invoke('controller.window.getSessions', {
        platform: platformDb,
        accountId,
      });
      if (res?.data) {
        syncPlatformSessions(platformDb, res.data, { silent: true });
      }
    } catch (error) {
      console.warn(`[platformUnread] load platform ${platformDb} failed:`, error);
    }
  });
  await Promise.all(tasks);
  emitChange();
}

/** IPC 回调：脚本上报在线状态与未读数（notify-online）时，更新对应会话 count */
function handleNotifyOnline(_event, args) {
  const { cardId, unreadCount, platform, onlineStatus } = args || {};
  const isOnline = onlineStatus === true || onlineStatus === 'true';
  patchSession({
    cardId,
    platform,
    count: isOnline ? (Number(unreadCount) || 0) : 0,
  });
}

/** IPC 回调：后台会话收到新消息（new-message-notify）时，标记 showBadge 为 true */
function handleNewMessageNotify(_event, data) {
  const { cardId, platform } = data || {};
  patchSession({
    cardId,
    platform,
    showBadge: true,
  });
}

/** 全局只注册一次 notify-online / new-message-notify 监听，避免与 AsideCard 互相覆盖 */
export function initPlatformUnreadIpc() {
  if (ipcInitialized) return;
  ipcInitialized = true;
  ipc.on('notify-online', handleNotifyOnline);
  ipc.on('new-message-notify', handleNewMessageNotify);
}
