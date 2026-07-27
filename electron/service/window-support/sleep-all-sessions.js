'use strict';

const { destroyView } = require('./view-manager');

/**
 * 休眠 app.viewsMap 中全部会话：销毁 WebContentsView，并更新 DB active_status。
 * @returns {{ successCount: number, failCount: number, cardIds: string[] }}
 */
async function sleepAllViewsMapSessions({ app, Log }) {
  const cardIds = Array.from(app.viewsMap?.keys?.() || [])
    .map((id) => String(id || '').trim())
    .filter(Boolean);

  let successCount = 0;
  let failCount = 0;

  for (const cardId of cardIds) {
    try {
      destroyView(cardId, { app, Log });
      await app.sdb.update(
        'cards',
        {
          active_status: 'false',
          online_status: 'false',
          // avatar_url: '',
          show_badge: 'false',
          unread_count: 0,
        },
        { card_id: cardId }
      );
      successCount += 1;
    } catch (error) {
      failCount += 1;
      Log?.error?.(`[sleepAllViewsMapSessions] failed for ${cardId}:`, error);
    }
  }

  if (cardIds.length > 0) {
    Log?.info?.(
      `[sleepAllViewsMapSessions] done: total=${cardIds.length}, success=${successCount}, fail=${failCount}`
    );
  }

  return { successCount, failCount, cardIds };
}

module.exports = {
  sleepAllViewsMapSessions,
};
