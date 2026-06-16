(() => {
  const ctx = window.__chat365_browser_ctx;
  if (!ctx?.ipc || window.__chat365_browser_state?.textToolsBound) return;
  const state = (window.__chat365_browser_state = window.__chat365_browser_state || {});
  state.textToolsBound = true;
  state.hoverCache = state.hoverCache || new Map();

  let selectionTimer = null;
  let hoverTimer = null;
  let lastHoverKey = '';
  let latestMouseX = 0;
  let latestMouseY = 0;
  let latestMouseTarget = null;
  const HOVER_HIDE_AFTER_MOVE_MS = 1000;
  const HOVER_MOVE_THRESHOLD_PX = 6;

  const hideActions = () => ctx.removeNode(state.selectionActions);

  const selectionRect = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount <= 0) return null;
    try {
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (rect && rect.width >= 0 && rect.height >= 0) return rect;
    } catch (_) {}
    return null;
  };

  const showTranslation = async ({ text, x, y, sourceType }) => {
    await ctx.fetchBrowserSettings?.().catch(() => {});
    if (ctx.isTextTranslateEnabled && !ctx.isTextTranslateEnabled()) {
      ctx.notify('文本翻译已关闭', 'is-warning');
      return;
    }
    const pop = ctx.showPopover({ x, y, text: '翻译中...' });
    try {
      const res = await ctx.translateText(text, { sourceType });
      const translated = ctx.cleanText(res?.data?.translatedText || res?.data?.translatedContent);
      pop.innerHTML = translated ? ctx.escapeHtml(translated) : ctx.escapeHtml(res?.msg || '翻译失败');
    } catch (error) {
      pop.textContent = error?.message || '翻译失败';
    }
  };

  const stopHoverResultWatcher = () => {
    if (state.hoverResultMoveHandler) {
      document.removeEventListener('mousemove', state.hoverResultMoveHandler, true);
      state.hoverResultMoveHandler = null;
    }
    if (state.hoverResultHideTimer) {
      window.clearTimeout(state.hoverResultHideTimer);
      state.hoverResultHideTimer = null;
    }
  };

  const keepHoverResultUntilMouseLeaves = (pop, originX, originY, sourceEl) => {
    stopHoverResultWatcher();
    if (!pop) return;
    const startX = Number(originX) || 0;
    const startY = Number(originY) || 0;
    const scheduleHide = () => {
      if (state.hoverResultHideTimer) return;
      state.hoverResultHideTimer = window.setTimeout(() => {
        ctx.removeNode(pop);
        stopHoverResultWatcher();
      }, HOVER_HIDE_AFTER_MOVE_MS);
    };
    const cancelHide = () => {
      if (!state.hoverResultHideTimer) return;
      window.clearTimeout(state.hoverResultHideTimer);
      state.hoverResultHideTimer = null;
    };
    const isMouseAway = (x, y, target) => {
      if (target?.closest?.('[data-chat365-browser-ui="1"]')) return false;
      if (sourceEl?.contains?.(target)) return false;
      const dx = Number(x) - startX;
      const dy = Number(y) - startY;
      return Math.sqrt(dx * dx + dy * dy) >= HOVER_MOVE_THRESHOLD_PX;
    };
    const syncByMouse = (x, y, target) => {
      if (!pop.isConnected) {
        stopHoverResultWatcher();
        return;
      }
      if (isMouseAway(x, y, target)) scheduleHide();
      else cancelHide();
    };
    state.hoverResultMoveHandler = (event) => {
      latestMouseX = event.clientX;
      latestMouseY = event.clientY;
      latestMouseTarget = event.target;
      syncByMouse(event.clientX, event.clientY, event.target);
    };
    document.addEventListener('mousemove', state.hoverResultMoveHandler, true);
    syncByMouse(latestMouseX, latestMouseY, latestMouseTarget);
  };

  const showSelectionActions = () => {
    const text = ctx.cleanText(window.getSelection?.().toString());
    if (!text || text.length < 2 || ctx.isEditable(document.activeElement)) {
      hideActions();
      return;
    }
    const rect = selectionRect();
    if (!rect) return;
    ctx.ensureStyle();
    hideActions();
    const box = document.createElement('div');
    box.className = 'chat365-browser-actions';
    box.setAttribute('data-chat365-browser-ui', '1');
    box.innerHTML = `
      <button class="chat365-browser-btn" data-action="translate">翻译</button>
      <button class="chat365-browser-btn secondary" data-action="copy">复制</button>
    `;
    document.body.appendChild(box);
    const boxRect = box.getBoundingClientRect();
    box.style.position = 'fixed';
    box.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - boxRect.width - 8))}px`;
    box.style.top = `${Math.max(8, rect.top - boxRect.height - 10)}px`;
    box.addEventListener('mousedown', (event) => event.preventDefault());
    box.addEventListener('click', async (event) => {
      const action = event.target?.getAttribute?.('data-action');
      if (action === 'copy') {
        await navigator.clipboard?.writeText(text).catch(() => {});
        ctx.notify('已复制', 'is-success');
        hideActions();
      } else if (action === 'translate') {
        hideActions();
        await showTranslation({ text, x: rect.left, y: rect.bottom + 8, sourceType: 'selection' });
      }
    });
    state.selectionActions = box;
  };

  document.addEventListener('selectionchange', () => {
    window.clearTimeout(selectionTimer);
    selectionTimer = window.setTimeout(showSelectionActions, 120);
  }, true);
  document.addEventListener('mousedown', (event) => {
    if (!event.target?.closest?.('[data-chat365-browser-ui="1"]')) hideActions();
  }, true);

  const pickHoverInfo = (target) => {
    if (!target || ctx.isEditable(target) || ctx.isSkipNode(target)) return null;
    const candidates = [];
    let node = target.nodeType === 1 ? target : target.parentElement;
    for (let i = 0; node && i < 4; i += 1, node = node.parentElement) {
      const text = ctx.getElementText(node);
      if (text.length >= 3 && text.length <= 240) candidates.push({ text, el: node });
    }
    return candidates.sort((a, b) => a.text.length - b.text.length)[0] || null;
  };

  document.addEventListener('mousemove', (event) => {
    latestMouseX = event.clientX;
    latestMouseY = event.clientY;
    latestMouseTarget = event.target;
    window.clearTimeout(hoverTimer);
    const target = event.target;
    const hoverInfo = pickHoverInfo(target);
    const text = hoverInfo?.text || '';
    if (!text || text === lastHoverKey || window.getSelection?.().toString()) return;
    hoverTimer = window.setTimeout(async () => {
      await ctx.fetchBrowserSettings?.().catch(() => {});
      if (ctx.isTextTranslateEnabled && !ctx.isTextTranslateEnabled()) return;
      lastHoverKey = text;
      const cacheKey = text.slice(0, 260);
      const cached = state.hoverCache.get(cacheKey);
      stopHoverResultWatcher();
      const originX = event.clientX;
      const originY = event.clientY;
      const pop = ctx.showPopover({ x: originX + 12, y: originY + 16, text: cached || '翻译中...' });
      if (cached) {
        keepHoverResultUntilMouseLeaves(pop, originX, originY, hoverInfo.el);
        return;
      }
      try {
        const res = await ctx.translateText(text, { sourceType: 'hover' });
        const translated = ctx.cleanText(res?.data?.translatedText || res?.data?.translatedContent);
        if (translated) state.hoverCache.set(cacheKey, translated);
        pop.textContent = translated || res?.msg || '翻译失败';
        if (translated) {
          keepHoverResultUntilMouseLeaves(pop, originX, originY, hoverInfo.el);
        } else {
          window.setTimeout(() => ctx.removeNode(pop), HOVER_HIDE_AFTER_MOVE_MS);
        }
      } catch (error) {
        pop.textContent = error?.message || '翻译失败';
        window.setTimeout(() => ctx.removeNode(pop), HOVER_HIDE_AFTER_MOVE_MS);
      }
    }, 1000);
  }, true);
})();
