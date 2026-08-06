(() => {
  const ctx = window.__chat365_instagram_ctx;
  if (!ctx?.ipc) return;

  const scriptGuideFriendListLockKeys = new Set();
  let scriptGuideFriendListLockOverlay = null;
  let scriptGuideFriendListLockTimer = null;
  let scriptGuideFriendListLockAutoReleaseTimer = null;

  const stopScriptGuideFriendListEvent = (event) => {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();
  };

  const getScriptGuideFriendListLockHost = () =>
    document.querySelector('div[id^="mount_0_0_"]') ||
    document.getElementById('react-root') ||
    document.getElementById('instagram') ||
    document.body;

  const ensureScriptGuideFriendListLockHostStyle = (host) => {
    if (!host || host === document.body) return;
    const style = window.getComputedStyle(host);
    if (style.position === 'static') {
      host.setAttribute('data-chat365-script-guide-lock-positioned', '1');
      host.style.position = 'relative';
    }
  };

  const updateScriptGuideFriendListLockOverlay = () => {
    if (!scriptGuideFriendListLockOverlay) return false;
    const host = getScriptGuideFriendListLockHost();
    if (!host || !host.isConnected) {
      scriptGuideFriendListLockOverlay.style.display = 'none';
      return false;
    }
    if (scriptGuideFriendListLockOverlay.parentElement !== host) {
      host.appendChild(scriptGuideFriendListLockOverlay);
    }
    ensureScriptGuideFriendListLockHostStyle(host);
    Object.assign(scriptGuideFriendListLockOverlay.style, {
      position: 'fixed',
      display: 'block',
      left: '0',
      top: '0',
      right: '0',
      bottom: '0',
      width: 'auto',
      height: 'auto',
    });
    return true;
  };

  const ensureScriptGuideFriendListLockOverlay = () => {
    if (scriptGuideFriendListLockOverlay?.isConnected) return scriptGuideFriendListLockOverlay;
    const overlay = document.createElement('div');
    overlay.setAttribute('data-chat365-script-guide-contact-lock', '1');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.title = 'AI \u6b63\u5728\u81ea\u52a8\u56de\u590d\uff0c\u6682\u4e0d\u53ef\u64cd\u4f5c';
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'display:none',
      'z-index:2147483000',
      'background:rgba(255,255,255,0.58)',
      'backdrop-filter:blur(1px)',
      'cursor:wait',
      'pointer-events:auto',
      'user-select:none',
      'touch-action:none',
      'box-sizing:border-box'
    ].join(';');
    const label = document.createElement('div');
    label.textContent = 'AI \u6b63\u5728\u81ea\u52a8\u56de\u590d\uff0c\u6682\u4e0d\u53ef\u64cd\u4f5c';
    label.style.cssText = [
      'position:absolute',
      'left:50%',
      'top:50%',
      'transform:translate(-50%,-50%)',
      'z-index:1',
      'padding:8px 14px',
      'border-radius:999px',
      'background:rgba(255,255,255,0.96)',
      'border:1px solid rgba(0,0,0,0.08)',
      'box-shadow:0 8px 24px rgba(0,0,0,0.16)',
      'font:13px/1.4 Arial,sans-serif',
      'color:#333',
      'white-space:nowrap',
      'pointer-events:none'
    ].join(';');
    overlay.appendChild(label);
    ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend'].forEach((eventName) => {
      overlay.addEventListener(eventName, stopScriptGuideFriendListEvent, true);
    });
    const host = getScriptGuideFriendListLockHost();
    ensureScriptGuideFriendListLockHostStyle(host);
    host?.appendChild(overlay);
    scriptGuideFriendListLockOverlay = overlay;
    return overlay;
  };

  const clearScriptGuideFriendListLockOverlay = () => {
    if (scriptGuideFriendListLockTimer) {
      window.clearInterval(scriptGuideFriendListLockTimer);
      scriptGuideFriendListLockTimer = null;
    }
    if (scriptGuideFriendListLockAutoReleaseTimer) {
      window.clearTimeout(scriptGuideFriendListLockAutoReleaseTimer);
      scriptGuideFriendListLockAutoReleaseTimer = null;
    }
    scriptGuideFriendListLockOverlay?.remove?.();
    scriptGuideFriendListLockOverlay = null;
  };

  ctx.beginScriptGuideFriendListLock = (lockKey = 'default', ttlMs = 120000) => {
    scriptGuideFriendListLockKeys.add(String(lockKey || 'default'));
    document
      .querySelectorAll('[data-chat365-script-guide-contact-lock="1"]')
      .forEach((node) => {
        if (node !== scriptGuideFriendListLockOverlay) node.remove?.();
      });
    ensureScriptGuideFriendListLockOverlay();
    updateScriptGuideFriendListLockOverlay();
    if (!scriptGuideFriendListLockTimer) {
      scriptGuideFriendListLockTimer = window.setInterval(updateScriptGuideFriendListLockOverlay, 1000);
    }
    if (scriptGuideFriendListLockAutoReleaseTimer) {
      window.clearTimeout(scriptGuideFriendListLockAutoReleaseTimer);
    }
    scriptGuideFriendListLockAutoReleaseTimer = window.setTimeout(() => {
      scriptGuideFriendListLockKeys.clear();
      clearScriptGuideFriendListLockOverlay();
    }, Math.max(10000, Number(ttlMs) || 120000));
    return true;
  };

  ctx.endScriptGuideFriendListLock = (lockKey = 'default') => {
    scriptGuideFriendListLockKeys.delete(String(lockKey || 'default'));
    if (scriptGuideFriendListLockKeys.size > 0) return true;
    clearScriptGuideFriendListLockOverlay();
    return true;
  };

  ctx.clearScriptGuideFriendListLock = () => {
    scriptGuideFriendListLockKeys.clear();
    clearScriptGuideFriendListLockOverlay();
    return true;
  };

  const createScriptGuideAutoReply = () => {
    const unreadDedupeMs = 60 * 1000;
    const unreadIntervalMs = 3000;
    const currentIntervalMs = 1200;
    const currentPreviewCount = 3;
    const historyCount = 10;
    const processedUnreadConversationIds = new Map();
    let unreadRunning = false;
    let unreadTimer = null;
    let currentTimer = null;
    let unreadIdleTicks = 0;
    let currentIdleTicks = 0;
    let currentState = { conversationId: '', historySignature: '', latestMessageSignature: '' };

    const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
    const isPageVisible = () => document.visibilityState !== 'hidden' && !document.hidden;
    const safeText = (value) => String(value == null ? '' : value).trim();
    const isInInstagramDialog = (node) => {
      if (!node?.closest) return false;
      if (node.closest('[role="dialog"], [aria-modal="true"], [data-visualcompletion="ignore"] [role="dialog"]')) return true;
      let cur = node.parentElement;
      for (let depth = 0; cur && depth < 8; depth += 1, cur = cur.parentElement) {
        const text = String(cur.innerText || cur.textContent || '').trim();
        if (
          /(^|\n)\s*(New message|新消息)\s*(\n|$)/i.test(text) &&
          /(To:|发给|搜索|Search)/i.test(text)
        ) return true;
      }
      return false;
    };
    const getInstagramMessageListBounds = () => {
      const wrap =
        (typeof ctx.getElement_FriendListWrap === 'function' && ctx.getElement_FriendListWrap()) ||
        document.querySelector('div[role="tabpanel"]');
      const rect = wrap?.getBoundingClientRect?.();
      return rect && rect.width > 120 && rect.height > 120 ? rect : null;
    };
    const isInInstagramMessageListColumn = (node) => {
      const rect = node?.getBoundingClientRect?.();
      if (!rect || rect.width <= 0 || rect.height <= 0) return false;
      const bounds = getInstagramMessageListBounds();
      if (bounds) {
        return (
          rect.left >= bounds.left - 6 &&
          rect.right <= bounds.right + 16 &&
          rect.top >= bounds.top - 24 &&
          rect.bottom <= bounds.bottom + 24
        );
      }
      return rect.left >= 300 && rect.right <= Math.min(window.innerWidth * 0.58, 900);
    };
    const getIdleDelay = (baseMs, idleTicks, maxMs) => {
      const factor = idleTicks >= 8 ? 5 : idleTicks >= 4 ? 3 : idleTicks >= 2 ? 2 : 1;
      return Math.min(maxMs, baseMs * factor);
    };
    const getHistory = (count = historyCount) => {
      const list = ctx.getLatestConversationMessageTexts?.(count, {
        filterPureEmoji: true,
        filterPureNumber: false,
      });
      return Array.isArray(list) ? list.filter((item) => safeText(item?.content)) : [];
    };
    const getHistorySignature = (history) => {
      try {
        return JSON.stringify(history);
      } catch (_) {
        return '';
      }
    };
    const getMessageSignature = (message) => {
      try {
        return message?.type && safeText(message?.content) ? JSON.stringify(message) : '';
      } catch (_) {
        return '';
      }
    };
    const emitAutoReply = (conversationId, history, source) => {
      ctx.ipc.send('script-guide-main-push', {
        action: 'persona-auto-reply-unread',
        source,
        platform: 'Instagram',
        chatId: conversationId,
        conversationId,
        userId: safeText(ctx.getContent_UserId?.()),
        friendId: safeText(ctx.getContent_FriendId_CurrentChat?.()) || conversationId,
        friendName: safeText(ctx.getContent_FriendName_CurrentChat?.()),
        history,
      });
    };
    const emitAgentMessage = (conversationId, history, source) => {
      ctx.ipc.send('script-guide-main-push', {
        action: 'persona-auto-reply-agent-message',
        source,
        platform: 'Instagram',
        chatId: conversationId,
        conversationId,
        userId: safeText(ctx.getContent_UserId?.()),
        friendId: safeText(ctx.getContent_FriendId_CurrentChat?.()) || conversationId,
        friendName: safeText(ctx.getContent_FriendName_CurrentChat?.()),
        history,
      });
    };
    const processCurrentConversation = async () => {
      if (!isPageVisible()) return false;
      const conversationId = safeText(ctx.getContent_ChatId_CurrentChat?.());
      if (!conversationId) {
        currentState = { conversationId: '', historySignature: '', latestMessageSignature: '' };
        return false;
      }
      const previewHistory = getHistory(currentPreviewCount);
      const signature = getHistorySignature(previewHistory);
      const latest = previewHistory[previewHistory.length - 1];
      const latestMessageSignature = getMessageSignature(latest);
      if (currentState.conversationId !== conversationId) {
        currentState = { conversationId, historySignature: signature, latestMessageSignature };
        return true;
      }
      if (!previewHistory.length || !signature || currentState.historySignature === signature) return false;
      const previousLatestMessageSignature = currentState.latestMessageSignature;
      currentState.historySignature = signature;
      currentState.latestMessageSignature = latestMessageSignature;
      if (
        previousLatestMessageSignature &&
        !previewHistory.some((item) => getMessageSignature(item) === previousLatestMessageSignature)
      ) {
        return true;
      }
      if (latest?.type !== 'user' || !safeText(latest?.content)) {
        if (latest?.type === 'assistant' && safeText(latest?.content)) {
          emitAgentMessage(conversationId, getHistory(historyCount), 'current-chat-agent-message');
        }
        return true;
      }
      const history = getHistory(historyCount);
      if (!history.length) return true;
      emitAutoReply(conversationId, history, 'current-chat-incoming');
      return true;
    };
    const pruneUnreadDedupe = () => {
      const now = Date.now();
      processedUnreadConversationIds.forEach((time, conversationId) => {
        if (now - time > unreadDedupeMs) processedUnreadConversationIds.delete(conversationId);
      });
    };
    const isBlueUnreadDotColor = (value) => {
      const raw = String(value || '').trim();
      if (/--ig-outgoing-message-bubble|--blue|#0095f6|#1877f2/i.test(raw)) return true;
      const m = String(value || '').match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
      if (!m) return false;
      const r = Number(m[1]);
      const g = Number(m[2]);
      const b = Number(m[3]);
      return b >= 140 && b > r + 25 && b >= g - 10;
    };
    const isBlueUnreadMarkerNode = (node) => {
      if (!node || isInInstagramDialog(node)) return false;
      const rect = node.getBoundingClientRect?.();
      if (!rect || rect.width < 1 || rect.height < 1 || rect.width > 20 || rect.height > 20) return false;
      const ratio = rect.width / rect.height;
      if (ratio < 0.72 || ratio > 1.38) return false;
      if (!isInInstagramMessageListColumn(node)) return false;
      const style = window.getComputedStyle?.(node);
      if (!style || style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || 1) <= 0) return false;
      const markerText = String(node.textContent || node.getAttribute?.('aria-label') || node.getAttribute?.('title') || '').trim();
      const hasUnreadText = /^unread$/i.test(markerText) || markerText === '未读';
      return hasUnreadText || isBlueUnreadDotColor(style.backgroundColor);
    };
    const isUnreadConversationItem = (item) => {
      if (!item || item.getAttribute?.('aria-selected') === 'true') return false;
      if (isInInstagramDialog(item)) return false;
      return Array.from(item.querySelectorAll?.('div, span, i') || []).some((node) => {
        return isBlueUnreadMarkerNode(node);
      });
    };
    const getConversationItemByUnreadMarker = (marker) => {
      if (!marker || !marker.isConnected) return null;
      if (isInInstagramDialog(marker)) return null;
      const selector = 'a[href*="/t/"], a[href*="/direct/"], [role="button"][tabindex="0"]';
      const isClickTarget = (node) => {
        if (!node || typeof node.matches !== 'function' || !node.matches(selector)) return false;
        if (isInInstagramDialog(node)) return false;
        const rect = node.getBoundingClientRect?.();
        return !!rect && rect.width >= 120 && rect.height >= 36 && isInInstagramMessageListColumn(node);
      };
      const isRowTarget = (node) => {
        if (!node || isInInstagramDialog(node)) return false;
        const rect = node.getBoundingClientRect?.();
        if (!rect || rect.width < 180 || rect.height < 36 || rect.height > 120) return false;
        if (!isInInstagramMessageListColumn(node)) return false;
        return !!node.querySelector?.('img, span, div');
      };
      let node = marker.parentElement;
      for (let depth = 0; node && depth < 10; depth += 1, node = node.parentElement) {
        if (isClickTarget(node) || isRowTarget(node)) return node;
        const candidates = Array.from(node.querySelectorAll?.(selector) || [])
          .filter((item) => item.contains(marker) && isClickTarget(item));
        if (candidates.length) return candidates[0];
      }
      return null;
    };
    const getUnreadItemsByMarkers = () => {
      const items = [];
      const seen = new Set();
      Array.from(document.querySelectorAll?.('div, span, i, [aria-label], [title]') || []).forEach((node) => {
        if (isInInstagramDialog(node)) return;
        if (!isBlueUnreadMarkerNode(node)) return;
        const item = getConversationItemByUnreadMarker(node);
        if (!item || item.getAttribute?.('aria-selected') === 'true') return;
        if (!isInInstagramMessageListColumn(item)) return;
        const itemKey = safeText(ctx.getContent_ChatId_ByFriendListItem?.(item)) || safeText(item.getAttribute?.('href')) || safeText(item.textContent).slice(0, 120);
        if (!itemKey || seen.has(itemKey)) return;
        seen.add(itemKey);
        items.push(item);
      });
      return items;
    };
    const getUnreadItems = () =>
      [
        ...(typeof ctx.getElements_UnreadFriendListItem === 'function'
          ? (ctx.getElements_UnreadFriendListItem() || [])
          : []),
        ...getUnreadItemsByMarkers(),
        ...(ctx.getElements_FriendListItem?.() || []).filter(isUnreadConversationItem)
      ].filter((item, index, list) => {
          const itemKey = safeText(ctx.getContent_ChatId_ByFriendListItem?.(item)) || safeText(item.getAttribute?.('href')) || safeText(item.textContent).slice(0, 120);
          return itemKey && list.findIndex((candidate) => (
            (safeText(ctx.getContent_ChatId_ByFriendListItem?.(candidate)) || safeText(candidate.getAttribute?.('href')) || safeText(candidate.textContent).slice(0, 120)) === itemKey
          )) === index;
        });
    const waitUntil = async (predicate, { timeoutMs = 8000, intervalMs = 150 } = {}) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (!isPageVisible()) return null;
        try {
          const result = await predicate();
          if (result) return result;
        } catch (_) {}
        await delay(intervalMs);
      }
      return null;
    };
    const clickConversationItem = (item) => {
      if (!item || typeof item.dispatchEvent !== 'function') return false;
      if (isInInstagramDialog(item)) return false;
      const selector = 'a[href*="/t/"], a[href*="/direct/"], [role="button"][tabindex="0"]';
      const isClickTarget = (node) => {
        if (!node || typeof node.matches !== 'function' || !node.matches(selector)) return false;
        if (isInInstagramDialog(node)) return false;
        const rect = node.getBoundingClientRect?.();
        return !!rect && rect.width >= 120 && rect.height >= 36 && isInInstagramMessageListColumn(node);
      };
      const isRowTarget = (node) => {
        if (!node || isInInstagramDialog(node)) return false;
        const rect = node.getBoundingClientRect?.();
        if (!rect || rect.width < 180 || rect.height < 36 || rect.height > 120) return false;
        if (!isInInstagramMessageListColumn(node)) return false;
        return !!node.querySelector?.('img, span, div');
      };
      const findInteractiveClickTarget = (node) => {
        if (!node) return null;
        if (isClickTarget(node)) return node;
        const nested = Array.from(node.querySelectorAll?.(selector) || [])
          .filter(isClickTarget)
          .sort((a, b) => {
            const ar = a.getBoundingClientRect?.();
            const br = b.getBoundingClientRect?.();
            return (br?.width || 0) * (br?.height || 0) - (ar?.width || 0) * (ar?.height || 0);
          })[0];
        if (nested) return nested;
        let cur = node.parentElement;
        for (let depth = 0; cur && depth < 4; depth += 1, cur = cur.parentElement) {
          if (isClickTarget(cur) && cur.contains(node)) return cur;
        }
        return null;
      };
      let normalizedTarget = (isClickTarget(item) || isRowTarget(item)) ? item : null;
      for (let node = item.parentElement, depth = 0; !normalizedTarget && node && depth < 10; depth += 1, node = node.parentElement) {
        if ((isClickTarget(node) || isRowTarget(node)) && node.contains(item)) normalizedTarget = node;
      }
      const clickTarget =
        findInteractiveClickTarget(normalizedTarget) ||
        normalizedTarget ||
        findInteractiveClickTarget(item) ||
        item;
      if (!isInInstagramMessageListColumn(clickTarget)) return false;
      clickTarget.scrollIntoView?.({ block: 'center' });
      const rect = clickTarget.getBoundingClientRect?.();
      const clientX = rect ? Math.max(rect.left + 8, rect.left + Math.min(rect.width / 2, 40)) : 0;
      const clientY = rect ? rect.top + rect.height / 2 : 0;
      const base = {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        clientX,
        clientY,
        button: 0,
      };
      try {
        if (typeof PointerEvent === 'function') {
          clickTarget.dispatchEvent(new PointerEvent('pointerdown', { ...base, pointerId: 1, buttons: 1, pointerType: 'mouse' }));
        }
        clickTarget.dispatchEvent(new MouseEvent('mousedown', { ...base, buttons: 1 }));
        if (typeof PointerEvent === 'function') {
          clickTarget.dispatchEvent(new PointerEvent('pointerup', { ...base, pointerId: 1, buttons: 0, pointerType: 'mouse' }));
        }
        clickTarget.dispatchEvent(new MouseEvent('mouseup', { ...base, buttons: 0 }));
        clickTarget.dispatchEvent(new MouseEvent('click', { ...base, detail: 1 }));
        clickTarget.click?.();
      } catch (_) {
        clickTarget.click?.();
      }
      return true;
    };
    const processOneUnreadConversation = async () => {
      if (!isPageVisible()) return false;
      if (unreadRunning) return true;
      pruneUnreadDedupe();
      const currentConversationId = safeText(ctx.getContent_ChatId_CurrentChat?.());
      const targetInfo = (getUnreadItems() || [])
        .map((item) => {
          const conversationId = safeText(ctx.getContent_ChatId_ByFriendListItem?.(item));
          const itemKey = conversationId || safeText(item.getAttribute?.('href')) || safeText(item.textContent).slice(0, 120);
          return { item, conversationId, itemKey };
        })
        .find(({ conversationId, itemKey }) => itemKey && !processedUnreadConversationIds.has(conversationId || itemKey));
      if (!targetInfo) return false;
      const { item: target, conversationId: targetConversationId, itemKey } = targetInfo;
      processedUnreadConversationIds.set(targetConversationId || itemKey, Date.now());
      unreadRunning = true;
      try {
        const clicked = clickConversationItem(target);
        if (!clicked) {
          processedUnreadConversationIds.delete(targetConversationId || itemKey);
          return true;
        }
        const opened = targetConversationId
          ? await waitUntil(
            () => safeText(ctx.getContent_ChatId_CurrentChat?.()) === targetConversationId && targetConversationId,
            { timeoutMs: 10000, intervalMs: 200 }
          )
          : await waitUntil(() => {
            const nextConversationId = safeText(ctx.getContent_ChatId_CurrentChat?.());
            return nextConversationId && nextConversationId !== currentConversationId ? nextConversationId : null;
          }, { timeoutMs: 10000, intervalMs: 200 });
        const fallbackConversationId = safeText(ctx.getContent_ChatId_CurrentChat?.()) || safeText(itemKey);
        const conversationId = safeText(opened || targetConversationId || fallbackConversationId);
        if (!conversationId) {
          processedUnreadConversationIds.delete(targetConversationId || itemKey);
          return true;
        }
        if (!targetConversationId) {
          processedUnreadConversationIds.delete(itemKey);
          processedUnreadConversationIds.set(conversationId, Date.now());
        }
        await waitUntil(() => (getHistory(currentPreviewCount).length ? true : null), { timeoutMs: 6000, intervalMs: 300 });
        const history = getHistory(historyCount);
        const latest = history[history.length - 1];
        if (latest?.type !== 'user' || !safeText(latest?.content)) return true;
        emitAutoReply(conversationId, history, 'unread-conversation');
        return true;
      } catch (error) {
        console.error('[Instagram_ScriptGuide] unread auto reply failed:', error);
        return true;
      } finally {
        unreadRunning = false;
      }
    };
    const clearTimers = () => {
      if (unreadTimer) window.clearTimeout(unreadTimer);
      if (currentTimer) window.clearTimeout(currentTimer);
      unreadTimer = null;
      currentTimer = null;
    };
    const startTimers = () => {
      if (!isPageVisible() || unreadTimer || currentTimer) return;
      const scheduleUnread = (delayMs = 0) => {
        unreadTimer = window.setTimeout(async () => {
          unreadTimer = null;
          if (!ctx.scriptGuideAutoReply?.started || !isPageVisible()) return;
          try {
            const active = await processOneUnreadConversation();
            unreadIdleTicks = active ? 0 : unreadIdleTicks + 1;
          } catch (error) {
            unreadIdleTicks = 0;
            console.error('[Instagram_ScriptGuide] unread tick failed:', error);
          }
          if (ctx.scriptGuideAutoReply?.started && isPageVisible()) {
            scheduleUnread(getIdleDelay(unreadIntervalMs, unreadIdleTicks, 15000));
          }
        }, delayMs);
      };
      const scheduleCurrent = (delayMs = 0) => {
        currentTimer = window.setTimeout(async () => {
          currentTimer = null;
          if (!ctx.scriptGuideAutoReply?.started || !isPageVisible()) return;
          try {
            const active = await processCurrentConversation();
            currentIdleTicks = active ? 0 : currentIdleTicks + 1;
          } catch (error) {
            currentIdleTicks = 0;
            console.error('[Instagram_ScriptGuide] current conversation tick failed:', error);
          }
          if (ctx.scriptGuideAutoReply?.started && isPageVisible()) {
            scheduleCurrent(getIdleDelay(currentIntervalMs, currentIdleTicks, 6000));
          }
        }, delayMs);
      };
      unreadIdleTicks = 0;
      currentIdleTicks = 0;
      scheduleUnread();
      scheduleCurrent();
    };
    const handleVisibilityChange = () => {
      if (!ctx.scriptGuideAutoReply?.started) return;
      if (isPageVisible()) {
        startTimers();
      } else {
        clearTimers();
      }
    };
    const stop = () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearTimers();
      unreadRunning = false;
      unreadIdleTicks = 0;
      currentIdleTicks = 0;
      currentState = { conversationId: '', historySignature: '', latestMessageSignature: '' };
      if (ctx.scriptGuideAutoReply) ctx.scriptGuideAutoReply.started = false;
    };
    const start = () => {
      if (ctx.scriptGuideAutoReply?.started) return;
      ctx.scriptGuideAutoReply = {
        started: true,
        stop,
        processCurrentConversation,
        processOneUnreadConversation,
      };
      document.addEventListener('visibilitychange', handleVisibilityChange);
      startTimers();
    };

    return { start, stop, processCurrentConversation, processOneUnreadConversation };
  };

  ctx.setupScriptGuideAutoReply = () => {
    if (!ctx.scriptGuideAutoReply) {
      ctx.scriptGuideAutoReply = createScriptGuideAutoReply();
    }
    ctx.scriptGuideAutoReply?.start?.();
  };
  ctx.stopScriptGuideAutoReply = () => ctx.scriptGuideAutoReply?.stop?.();
})();
