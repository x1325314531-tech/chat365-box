'use strict';

const { app } = require('electron');
const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { destroyView } = require('../service/window-support/view-manager');
const { sleepAllViewsMapSessions } = require('../service/window-support/sleep-all-sessions');

function normalizeText(value) {
  return String(value || '').trim();
}

class CardCtrController extends Controller { 
  constructor(ctx) {
    super(ctx);
  }

  async sleepSession(args = {}) {
    const cardId = normalizeText(args.cardId || args.card_id);
    if (!cardId) {
      return { status: false, message: 'cardId 不能为空', data: null };
    }

    try {
      destroyView(cardId, { app, Log });
      await app.sdb.update('cards', {
        active_status: 'false',
        online_status: 'false',
        // avatar_url: '',//不清空头像
        show_badge: 'false',
        unread_count: 0,
      }, { card_id: cardId });
      return {
        status: true,
        message: '会话已休眠',
        data: { cardId },
      };
    } catch (error) {
      Log.error('[cardCtr.sleepSession] failed:', error);
      return {
        status: false,
        message: error?.message || '会话休眠失败',
        data: { cardId },
      };
    }
  }

  /** 休眠 app.viewsMap 中全部会话（登录过期等场景） */
  async sleepAllSessions() {
    try {
      const result = await sleepAllViewsMapSessions({ app, Log });
      return {
        status: result.failCount === 0,
        message: result.cardIds.length ? '已全部休眠' : '当前无运行中会话',
        data: result,
      };
    } catch (error) {
      Log.error('[cardCtr.sleepAllSessions] failed:', error);
      return {
        status: false,
        message: error?.message || '全部休眠失败',
        data: null,
      };
    }
  }

  async remarkSessionName(args = {}) {
    const cardId = normalizeText(args.cardId || args.card_id);
    const name = normalizeText(args.name);
    if (!cardId) {
      return { status: false, message: 'cardId 不能为空', data: null };
    }
    if (!name) {
      return { status: false, message: '会话名称不能为空', data: null };
    }

    try {
      const card = await app.sdb.selectOne('cards', { card_id: cardId });
      if (!card) {
        return { status: false, message: '未找到会话', data: { cardId } };
      }

      await app.sdb.update('cards', { card_name: name }, { card_id: cardId });

      const cardConfig = await app.sdb.selectOne('card_config', { card_id: cardId });
      if (cardConfig) {
        await app.sdb.update('card_config', { name }, { card_id: cardId });
      }

      return {
        status: true,
        message: '会话备注已更新',
        data: { cardId, name },
      };
    } catch (error) {
      Log.error('[cardCtr.remarkSessionName] failed:', error);
      return {
        status: false,
        message: error?.message || '会话备注失败',
        data: { cardId, name },
      };
    }
  }

  async updateSessionMeta(args = {}) {
    const cardId = normalizeText(args.cardId || args.card_id);
    const name = normalizeText(args.name || args.sessionName || args.cardName);
    const sessionId = normalizeText(args.sessionId || args.session_id);
    const platformUrl = normalizeText(args.platformUrl || args.platform_url);
    const platform = normalizeText(args.platform);
    const accountId = normalizeText(args.accountId || args.account_id);
    const sortOrder = Number(args.sortOrder ?? args.sort_order) || 0;

    if (!cardId) {
      return { status: false, message: 'cardId 不能为空', data: null };
    }

    try {
      const card = await app.sdb.selectOne('cards', { card_id: cardId });
      if (!card) {
        return { status: false, message: '未找到会话', data: { cardId } };
      }

      const cardUpdate = {};
      if (name) cardUpdate.card_name = name;
      if (sessionId) cardUpdate.session_id = sessionId;
      if (platformUrl && platformUrl !== 'about:blank') cardUpdate.platform_url = platformUrl;
      if (sortOrder > 0) cardUpdate.sort_order = sortOrder;

      if (Object.keys(cardUpdate).length > 0) {
        const conditions = { card_id: cardId };
        if (platform) conditions.platform = platform;
        if (accountId) conditions.account_id = accountId;
        const count = await app.sdb.update('cards', cardUpdate, conditions);
        if (count === 0) {
          await app.sdb.update('cards', cardUpdate, { card_id: cardId });
        }
      }

      if (name) {
        const cardConfig = await app.sdb.selectOne('card_config', { card_id: cardId });
        if (cardConfig) {
          await app.sdb.update('card_config', { name }, { card_id: cardId });
        }
      }

      return {
        status: true,
        message: '会话信息已更新',
        data: { cardId, name, sessionId, platformUrl, sortOrder },
      };
    } catch (error) {
      Log.error('[cardCtr.updateSessionMeta] failed:', error);
      return {
        status: false,
        message: error?.message || '会话信息更新失败',
        data: { cardId, name, sessionId, platformUrl, sortOrder },
      };
    }
  }
}

module.exports = CardCtrController;