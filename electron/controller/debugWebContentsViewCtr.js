'use strict';

const { logger: Log } = require('ee-core/log');
const { app } = require('electron');

function readViewVisible(view) {
  if (!view) return false;
  try {
    if (typeof view.getVisible === 'function') {
      return view.getVisible();
    }
  } catch (_) {}
  return null;
}

function buildActiveSessionLine(info) {
  return [
    'active',
    `cardId=${info.cardId}`,
    `cardName=${info.cardName}`,
    `platform=${info.platform}`,
    `webContentsId=${info.webContentsId ?? ''}`,
    `windowId=${info.windowId ?? ''}`,
    `visible=${info.visible}`,
    `isActiveView=${info.isActiveView}`,
    `destroyed=${info.destroyed}`,
    info.url ? `url=${info.url}` : null,
  ].filter(Boolean).join(' | ');
}

/**
 * 调试专用：dump app.viewsMap 中各 WebContentsView 的运行时信息。
 * IPC：controller.debugWebContentsViewCtr.dumpViewsMapInfo
 */
class DebugWebContentsViewCtrController {
  /**
   * 调试专用：汇总 DB 中 active_status=true 的会话，并对照 viewsMap / visible。
   * IPC：controller.debugWebContentsViewCtr.getActiveSessionInfo
   * @param {{ platform?: string, accountId?: string }} args
   */
  async getActiveSessionInfo(args = {}) {
    try {
      const { platform, accountId } = args;
      const activeViewId = app.__chat365_activeViewId ?? null;
      const allowSessionViewDisplay = app.allowSessionViewDisplay !== false;
      const lines = [];
      const items = [];

      const query = { active_status: 'true' };
      if (platform) query.platform = platform;
      if (accountId) query.account_id = accountId;

      let activeCards = [];
      try {
        activeCards = await app.sdb.select('cards', query);
      } catch (error) {
        Log.warn('[activeSession] 读取 cards 表失败:', error?.message || error);
        return {
          status: false,
          message: error?.message || String(error),
          activeViewId,
          allowSessionViewDisplay,
          lines: [],
          items: [],
          count: 0,
        };
      }

      for (const card of activeCards || []) {
        const cardId = card?.card_id;
        if (!cardId) continue;

        const view = app.viewsMap?.get(cardId);
        let webContentsId = null;
        let visible = null;
        let destroyed = true;
        let url = '';

        if (view && !view.webContents.isDestroyed()) {
          destroyed = false;
          webContentsId = view.webContents.id;
          visible = readViewVisible(view);
          url = view.webContents.getURL?.() || '';
        }

        const info = {
          cardId,
          cardName: card.card_name ?? '',
          platform: card.platform ?? '',
          windowId: card.window_id ?? '',
          webContentsId,
          visible,
          destroyed,
          url,
          isActiveView: webContentsId != null && activeViewId === webContentsId,
          dbActiveStatus: card.active_status ?? '',
          onlineStatus: card.online_status ?? '',
        };
        const line = buildActiveSessionLine(info);
        lines.push(line);
        items.push(info);
        Log.info(line);
      }

      if (items.length === 0) {
        const scope = platform ? ` (platform=${platform})` : '';
        const emptyLine = `[activeSession] 无 active_status=true 的会话${scope}`;
        lines.push(emptyLine);
        Log.info(emptyLine);
      }

      const summary = `[activeSession] DB选中 ${items.length} 条 | activeViewId=${activeViewId ?? 'null'} | allowSessionViewDisplay=${allowSessionViewDisplay}`;
      lines.push(summary);
      Log.info(summary);

      return {
        status: true,
        count: items.length,
        activeViewId,
        allowSessionViewDisplay,
        items,
        lines,
      };
    } catch (error) {
      Log.error('getActiveSessionInfo 失败:', error);
      return {
        status: false,
        message: error?.message || String(error),
        lines: [],
        items: [],
        count: 0,
      };
    }
  }

  async dumpViewsMapInfo() {
    try {
      const lines = [];
      const items = [];
      const activeViewId = app.__chat365_activeViewId ?? null;
      const allowSessionViewDisplay = app.allowSessionViewDisplay !== false;

      if (!app.viewsMap || app.viewsMap.size === 0) {
        const emptyLine = '[viewsMap] 当前无会话 WebView';
        Log.info(emptyLine);
        return {
          status: true,
          count: 0,
          activeViewId,
          allowSessionViewDisplay,
          lines: [emptyLine],
          items: [],
        };
      }

      const cardById = new Map();
      try {
        const rows = await app.sdb.select('cards', {});
        for (const row of rows || []) {
          if (row?.card_id) cardById.set(row.card_id, row);
        }
      } catch (error) {
        Log.warn('[viewsMap] 读取 cards 表失败:', error?.message || error);
      }

      let index = 0;
      for (const [cardId, view] of app.viewsMap) {
        index += 1;
        const card = cardById.get(cardId);
        if (!view || view.webContents.isDestroyed()) {
          const line = `${index}. cardId=${cardId} | cardName=${card?.card_name ?? ''} | destroyed=true | platform=${card?.platform ?? ''} | activeStatus=${card?.active_status ?? ''}`;
          lines.push(line);
          items.push({
            index,
            cardId,
            cardName: card?.card_name ?? '',
            destroyed: true,
            platform: card?.platform ?? '',
            activeStatus: card?.active_status ?? '',
          });
          Log.info(line);
          continue;
        }

        const wc = view.webContents;
        let bounds = null;
        try {
          bounds = typeof view.getBounds === 'function' ? view.getBounds() : null;
        } catch (_) {}

        const info = {
          index,
          cardId,
          cardName: card?.card_name ?? '',
          webContentsId: wc.id,
          windowId: card?.window_id ?? '',
          visible: readViewVisible(view),
          destroyed: false,
          platform: card?.platform ?? '',
          activeStatus: card?.active_status ?? '',
          onlineStatus: card?.online_status ?? '',
          showBadge: card?.show_badge ?? '',
          url: wc.getURL?.() || '',
          isActiveView: activeViewId === wc.id,
          partition: `persist:${cardId}`,
          bounds,
        };
        const line = [
          `${index}. cardId=${info.cardId}`,
          `cardName=${info.cardName}`,
          `webContentsId=${info.webContentsId}`,
          `windowId=${info.windowId}`,
          `visible=${info.visible}`,
          `isActiveView=${info.isActiveView}`,
          `platform=${info.platform}`,
          `activeStatus=${info.activeStatus}`,
          `onlineStatus=${info.onlineStatus}`,
          `showBadge=${info.showBadge}`,
          `url=${info.url}`,
          `partition=${info.partition}`,
          bounds ? `bounds=${JSON.stringify(bounds)}` : null,
        ].filter(Boolean).join(' | ');
        lines.push(line);
        items.push(info);
        Log.info(line);
      }

      const summary = `[viewsMap] 共 ${index} 条 | activeViewId=${activeViewId ?? 'null'} | allowSessionViewDisplay=${allowSessionViewDisplay}`;
      lines.push(summary);
      Log.info(summary);

      return {
        status: true,
        count: index,
        activeViewId,
        allowSessionViewDisplay,
        lines,
        items,
      };
    } catch (error) {
      Log.error('dumpViewsMapInfo 失败:', error);
      return { status: false, message: error?.message || String(error), lines: [], items: [] };
    }
  }
}

DebugWebContentsViewCtrController.toString = () => '[class DebugWebContentsViewCtrController]';
module.exports = DebugWebContentsViewCtrController;
