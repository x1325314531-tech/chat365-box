const resolveCardId = (activeCard) => activeCard?.card_id || activeCard?.cardId || '';

const resolveAccountId = () => {
  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    return userInfo?.accountId;
  } catch (_) {
    return undefined;
  }
};

const noop = () => {};
async function runJsOnActiveCard({ getActiveCard, ipc, code, emptyTip, onWarning }) {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    onWarning(emptyTip);
    return null;
  }
  const cardId = resolveCardId(activeCard);
  return ipc.invoke('controller.window.sendToWebViewAndRunJS', {
    cardId: String(cardId),
    code,
  });
}

export async function openUrlByWebContent({
  getActiveCard,
  ipc,
  platform,
  url,
  emptyTip = '请先在左侧选择一个会话',
  failTip = '打开会话失败',
  onWarning = noop,
  onError = noop,
}) {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    onWarning(emptyTip);
    return { success: false, reason: 'NO_ACTIVE_CARD' };
  }

  const accountId = resolveAccountId();
  const cardId = resolveCardId(activeCard);
  const result = await ipc.invoke('controller.window.openSessionWithUrl', {
    platform,
    cardId: String(cardId),
    accountId,
    url,
  });

  if (!result?.status) {
    onError(result?.message || failTip);
    return { success: false, reason: 'OPEN_URL_FAILED', result };
  }
  return { success: true, result };
}

export async function openUrlByJs({
  getActiveCard,
  ipc,
  url,
  emptyTip = '请先在左侧选择一个会话',
  onWarning = noop,
}) {
  const urlLit = JSON.stringify(url);
  const jsRes = await runJsOnActiveCard({
    getActiveCard,
    ipc,
    emptyTip,
    onWarning,
    code: `(() => {
    try {
      window.location.href = ${urlLit};
      return { ok: true };
    } catch (e) {
      return { ok: false, message: e?.message || String(e) };
    }
  })()`,
  });
  if (!jsRes) {
    return { success: false, reason: 'NO_ACTIVE_CARD' };
  }

  if (jsRes?.status === true && jsRes.data?.ok !== false) {
    return { success: true, result: jsRes };
  }
  return { success: false, reason: 'JS_REDIRECT_FAILED', result: jsRes };
}

export async function openUrlByMerge(opts) {
  const jsResult = await openUrlByJs(opts);
  if (jsResult.success) return jsResult;
  return openUrlByWebContent(opts);
}
