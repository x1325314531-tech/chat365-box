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

  const hideActions = () => {
    ctx.removeNode(state.selectionActions);
    state.selectionActions = null;
  };

  let selectionStartPointer = { x: 0, y: 0 };
  let selectionEndPointer = { x: 0, y: 0 };

  document.addEventListener('mousedown', (event) => {
    selectionStartPointer.x = event.clientX;
    selectionStartPointer.y = event.clientY;
  }, true);

  document.addEventListener('mouseup', (event) => {
    selectionEndPointer.x = event.clientX;
    selectionEndPointer.y = event.clientY;
  }, true);

  const isUsableRect = (rect) =>
    !!rect && Number.isFinite(rect.left) && Number.isFinite(rect.top)
    && (rect.width > 0 || rect.height > 0 || rect.right > rect.left || rect.bottom > rect.top);

  const rectFromRangePoint = (range, toStart) => {
    if (!range) return null;
    try {
      const probe = range.cloneRange();
      probe.collapse(toStart);
      const rects = Array.from(probe.getClientRects?.() || []);
      const hit = rects.find((r) => r && (r.width > 0 || r.height > 0)) || rects[0];
      if (hit && Number.isFinite(hit.left) && Number.isFinite(hit.top)) return hit;
      const bound = probe.getBoundingClientRect?.();
      if (isUsableRect(bound)) return bound;
    } catch (_) {}
    return null;
  };

  const rectFromCaretAtPoint = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (typeof document.caretRangeFromPoint !== 'function') return null;
    let range;
    try {
      range = document.caretRangeFromPoint(x, y);
    } catch (_) {
      return null;
    }
    return rectFromRangePoint(range, true);
  };

  const rectFromPointer = (pointer) => {
    if (!pointer || (!pointer.x && !pointer.y)) return null;
    const caretRect = rectFromCaretAtPoint(pointer.x, pointer.y);
    if (caretRect) return caretRect;
    return {
      left: pointer.x,
      top: pointer.y,
      right: pointer.x,
      bottom: pointer.y,
      width: 0,
      height: 0,
    };
  };

  const selectionRect = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount <= 0 || sel.isCollapsed) return null;
    try {
      const range = sel.getRangeAt(0);
      const clientRects = Array.from(range.getClientRects?.() || []).filter(
        (r) => r && (r.width > 0 || r.height > 0)
      );
      if (clientRects.length) {
        const first = clientRects[0];
        const last = clientRects[clientRects.length - 1];
        let minTop = Infinity;
        let minLeft = Infinity;
        let maxRight = -Infinity;
        let maxBottom = -Infinity;
        for (const r of clientRects) {
          minTop = Math.min(minTop, r.top);
          minLeft = Math.min(minLeft, r.left);
          maxRight = Math.max(maxRight, r.right);
          maxBottom = Math.max(maxBottom, r.bottom);
        }
        return {
          top: first.top,
          left: first.left,
          right: maxRight,
          bottom: last.bottom,
          width: maxRight - minLeft,
          height: maxBottom - minTop,
        };
      }
      const rect = range.getBoundingClientRect();
      if (isUsableRect(rect)) {
        return {
          top: rect.top,
          left: rect.left,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        };
      }
      const startRect = rectFromRangePoint(range, true);
      const endRect = rectFromRangePoint(range, false);
      if (startRect) {
        return {
          top: startRect.top,
          left: startRect.left,
          right: endRect?.right ?? startRect.right,
          bottom: endRect?.bottom ?? startRect.bottom,
          width: Math.max((endRect?.right ?? startRect.right) - startRect.left, 0),
          height: Math.max((endRect?.bottom ?? startRect.bottom) - startRect.top, 0),
        };
      }
    } catch (_) {}
    const backward =
      selectionEndPointer.x < selectionStartPointer.x
      || (selectionEndPointer.x === selectionStartPointer.x && selectionEndPointer.y < selectionStartPointer.y);
    const anchorPointer = backward ? selectionEndPointer : selectionStartPointer;
    return rectFromPointer(anchorPointer) || rectFromPointer(selectionEndPointer);
  };

  const placeSelectionActionsBox = (box, rect) => {
    const gap = 10;
    box.style.position = 'fixed';
    box.style.visibility = 'hidden';
    box.style.left = '-9999px';
    box.style.top = '0';
    box.style.zIndex = '2147483646';
    const boxRect = box.getBoundingClientRect();
    const boxW = boxRect.width || 0;
    const boxH = boxRect.height || 0;
    const anchorLeft = Number.isFinite(rect.left) ? rect.left : 8;
    const anchorTop = Number.isFinite(rect.top) ? rect.top : 8;
    let left = anchorLeft;
    left = Math.max(8, Math.min(left, window.innerWidth - boxW - 8));
    let top = anchorTop - boxH - gap;
    if (top < 8) {
      top = (Number.isFinite(rect.bottom) ? rect.bottom : anchorTop) + gap;
    }
    top = Math.max(8, Math.min(top, window.innerHeight - boxH - 8));
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.visibility = '';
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
    if (ctx.isFloatsDismissedByScroll?.()) {
      if (!text || text === state.dismissedSelectionText) {
        hideActions();
        return;
      }
      ctx.clearScrollDismiss?.();
    }
    if (!text || text.length < 2 || ctx.isEditable(document.activeElement)) {
      hideActions();
      return;
    }
    const rect = selectionRect();
    if (!rect) return;
    ctx.ensureStyle();
    if (state.selectionActions?.isConnected) {
      placeSelectionActionsBox(state.selectionActions, rect);
      ctx.markTranslateFloatVisible?.();
      return;
    }
    hideActions();
    const box = document.createElement('div');
    box.className = 'chat365-browser-actions';
    box.setAttribute('data-chat365-browser-ui', '1');
    box.innerHTML = `
      <button class="chat365-browser-btn" data-action="translate">翻译</button>
      <button class="chat365-browser-btn secondary" data-action="copy">复制</button>
    `;
    document.body.appendChild(box);
    placeSelectionActionsBox(box, rect);
    box.addEventListener('mousedown', (event) => event.preventDefault());
    box.addEventListener('click', async (event) => {
      const action = event.target?.getAttribute?.('data-action');
      const selectedText = ctx.cleanText(window.getSelection?.().toString());
      if (!selectedText) return;
      const actionRect = selectionRect();
      if (action === 'copy') {
        await navigator.clipboard?.writeText(selectedText).catch(() => {});
        ctx.notify('已复制', 'is-success');
        hideActions();
      } else if (action === 'translate') {
        hideActions();
        const x = actionRect?.left ?? selectionEndPointer.x;
        const y = (actionRect?.bottom ?? selectionEndPointer.y) + 8;
        await showTranslation({ text: selectedText, x, y, sourceType: 'selection' });
      }
    });
    state.selectionActions = box;
    ctx.markTranslateFloatVisible?.();
  };

  const scheduleSelectionActions = () => {
    window.clearTimeout(selectionTimer);
    selectionTimer = window.setTimeout(() => {
      requestAnimationFrame(() => {
        showSelectionActions();
      });
    }, 80);
  };

  const onHideAllFloats = () => {
    state.dismissedSelectionText = ctx.cleanText(window.getSelection?.().toString()) || '';
    window.clearTimeout(hoverTimer);
    window.clearTimeout(selectionTimer);
    stopHoverResultWatcher();
    lastHoverKey = '';
    hideActions();
  };

  document.addEventListener('selectionchange', scheduleSelectionActions, true);
  document.addEventListener('mouseup', scheduleSelectionActions, true);
  document.addEventListener('chat365-browser-hide-floats', onHideAllFloats, true);
  document.addEventListener('mousedown', (event) => {
    if (!event.target?.closest?.('[data-chat365-browser-ui="1"]')) hideActions();
  }, true);

  const MIN_HOVER_TEXT = 3;
  const MAX_HOVER_TEXT = 240;
  const MEDIA_TAGS = new Set(['IMG', 'VIDEO', 'CANVAS', 'PICTURE', 'SVG']);

  const normalizeHoverText = (raw) => {
    const text = ctx.cleanText(raw);
    if (text.length < MIN_HOVER_TEXT) return '';
    return text.length > MAX_HOVER_TEXT ? text.slice(0, MAX_HOVER_TEXT) : text;
  };

  const isHoverTextCandidate = (el) => {
    if (!el || el.nodeType !== 1) return false;
    if (ctx.isEditable(el) || ctx.isSkipNode(el)) return false;
    const tag = String(el.tagName || '').toUpperCase();
    if (MEDIA_TAGS.has(tag) || tag === 'HTML' || tag === 'BODY') return false;
    try {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    } catch (_) {}
    return true;
  };

  const pickHoverInfoLegacy = (target) => {
    if (!target || ctx.isEditable(target) || ctx.isSkipNode(target)) return null;
    const candidates = [];
    let node = target.nodeType === 1 ? target : target.parentElement;
    for (let i = 0; node && i < 4; i += 1, node = node.parentElement) {
      if (!isHoverTextCandidate(node)) continue;
      const text = normalizeHoverText(ctx.getElementText(node));
      if (text) candidates.push({ text, el: node });
    }
    return candidates.sort((a, b) => a.text.length - b.text.length)[0] || null;
  };

  const pushHoverCandidate = (candidates, seen, el, rawText) => {
    const text = normalizeHoverText(rawText);
    if (!text || !el || seen.has(el)) return;
    seen.add(el);
    candidates.push({ text, el });
  };

  const getTextFromCaretAtPoint = (x, y) => {
    if (typeof document.caretRangeFromPoint !== 'function') return null;
    let range;
    try {
      range = document.caretRangeFromPoint(x, y);
    } catch (_) {
      return null;
    }
    if (!range) return null;
    const container = range.startContainer;
    if (container?.nodeType === Node.TEXT_NODE) {
      const parent = container.parentElement;
      if (!parent || !isHoverTextCandidate(parent)) return null;
      const full = String(container.textContent || '');
      if (full.length >= MIN_HOVER_TEXT && full.length <= MAX_HOVER_TEXT) {
        return { text: ctx.cleanText(full), el: parent };
      }
      const offset = Math.min(Math.max(range.startOffset || 0, 0), full.length);
      let start = offset;
      let end = offset;
      while (start > 0 && !/[\n。！？!?；;]/.test(full[start - 1])) start -= 1;
      while (end < full.length && !/[\n。！？!?；;]/.test(full[end])) end += 1;
      const chunk = normalizeHoverText(full.slice(start, end));
      if (chunk) return { text: chunk, el: parent };
    }
    if (container?.nodeType === 1 && isHoverTextCandidate(container)) {
      const text = normalizeHoverText(ctx.getElementText(container));
      if (text) return { text, el: container };
    }
    return null;
  };

  const containsPoint = (el, x, y) => {
    if (!el?.getBoundingClientRect) return false;
    const rect = el.getBoundingClientRect();
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  };

  const findTextElementUnderPoint = (x, y, root, depth = 0) => {
    if (!root || depth > 8) return null;
    let best = null;
    const children = root.children ? Array.from(root.children) : [];
    for (const child of children) {
      if (!containsPoint(child, x, y)) continue;
      if (isHoverTextCandidate(child)) {
        const text = normalizeHoverText(ctx.getElementText(child));
        if (text && (!best || text.length < best.text.length)) {
          best = { text, el: child };
        }
      }
      const nested = findTextElementUnderPoint(x, y, child, depth + 1);
      if (nested && (!best || nested.text.length < best.text.length)) best = nested;
    }
    return best;
  };

  const pickHoverInfoAtPoint = (x, y, target) => {
    const legacy = pickHoverInfoLegacy(target);
    if (legacy) return legacy;

    if (!target || ctx.isEditable(target) || ctx.isSkipNode(target)) return null;
    const candidates = [];
    const seen = new Set();

    const stack = typeof document.elementsFromPoint === 'function'
      ? document.elementsFromPoint(x, y)
      : [document.elementFromPoint(x, y)].filter(Boolean);

    for (const el of stack) {
      if (!isHoverTextCandidate(el)) continue;
      pushHoverCandidate(candidates, seen, el, ctx.getElementText(el));
    }

    const caretInfo = getTextFromCaretAtPoint(x, y);
    if (caretInfo) pushHoverCandidate(candidates, seen, caretInfo.el, caretInfo.text);

    const topEl = stack[0] || (target.nodeType === 1 ? target : target.parentElement);
    if (topEl && MEDIA_TAGS.has(String(topEl.tagName || '').toUpperCase())) {
      let parent = topEl.parentElement;
      for (let i = 0; parent && i < 6; i += 1, parent = parent.parentElement) {
        const found = findTextElementUnderPoint(x, y, parent, 0);
        if (found) pushHoverCandidate(candidates, seen, found.el, found.text);
      }
    }

    if (!candidates.length) return null;
    return candidates.sort((a, b) => a.text.length - b.text.length)[0];
  };

  document.addEventListener('mousemove', (event) => {
    latestMouseX = event.clientX;
    latestMouseY = event.clientY;
    latestMouseTarget = event.target;
    window.clearTimeout(hoverTimer);
    const target = event.target;
    const hoverInfo = pickHoverInfoAtPoint(event.clientX, event.clientY, target);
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
