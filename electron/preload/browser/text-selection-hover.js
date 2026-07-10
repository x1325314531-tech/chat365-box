'use strict';

function createBrowserTextSelectionHoverController(deps = {}) {
  const { window, document, tools } = deps;
  const state = tools?.state;

  let initialized = false;

  function createSelectionActionsController() {
    let selectionTimer = null;

    const hideActions = () => {
      tools.removeNode(state.selectionActions);
      state.selectionActions = null;
    };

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
      await tools.fetchBrowserSettings?.().catch(() => {});
      if (tools.isTextTranslateEnabled && !tools.isTextTranslateEnabled()) {
        tools.notify('文本翻译已关闭', 'is-warning');
        return;
      }
      const pop = tools.showPopover({ x, y, text: '翻译中...' });
      try {
        const res = await tools.translateText(text, { sourceType });
        const translated = tools.cleanText(res?.data?.translatedText || res?.data?.translatedContent);
        pop.innerHTML = translated ? tools.escapeHtml(translated) : tools.escapeHtml(res?.msg || '翻译失败');
      } catch (error) {
        pop.textContent = error?.message || '翻译失败';
      }
    };

    const showSelectionActions = () => {
      const text = tools.cleanText(window.getSelection?.().toString());
      if (!text || text.length < 2 || tools.isEditable(document.activeElement)) {
        hideActions();
        return;
      }
      const rect = selectionRect();
      if (!rect) return;
      tools.ensureStyle();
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
          tools.notify('已复制', 'is-success');
          hideActions();
        } else if (action === 'translate') {
          hideActions();
          await showTranslation({ text, x: rect.left, y: rect.bottom + 8, sourceType: 'selection' });
        }
      });
      state.selectionActions = box;
      tools.markTranslateFloatVisible?.();
    };

    const handleSelectionChange = () => {
      window.clearTimeout(selectionTimer);
      selectionTimer = window.setTimeout(showSelectionActions, 120);
    };

    const handleMouseDown = (event) => {
      if (!event.target?.closest?.('[data-chat365-browser-ui="1"]')) hideActions();
    };

    const init = () => {
      document.addEventListener('selectionchange', handleSelectionChange, true);
      document.addEventListener('mousedown', handleMouseDown, true);
    };

    const destroy = () => {
      document.removeEventListener('selectionchange', handleSelectionChange, true);
      document.removeEventListener('mousedown', handleMouseDown, true);
      window.clearTimeout(selectionTimer);
      hideActions();
    };

    return {
      init,
      destroy,
    };
  }

  function createHoverTranslateController() {
    let hoverTimer = null;
    let lastHoverKey = '';
    let latestMouseX = 0;
    let latestMouseY = 0;
    let latestMouseTarget = null;

    const HOVER_HIDE_AFTER_MOVE_MS = 1000;
    const HOVER_MOVE_THRESHOLD_PX = 6;
    const MIN_HOVER_TEXT = 3;
    const MAX_HOVER_TEXT = 240;
    const MEDIA_TAGS = new Set(['IMG', 'VIDEO', 'CANVAS', 'PICTURE', 'SVG']);

    // 过滤 hidden/aria-hidden/隐藏域等肉眼不可见、但仍留在 DOM 中的节点。
    const isHiddenLikeElement = (el) => {
      const node = el?.nodeType === 1 ? el : el?.parentElement;
      if (!node) return true;
      if (node.closest?.('[hidden], [inert], [aria-hidden="true"], input[type="hidden"]')) return true;
      const style = window.getComputedStyle?.(node);
      if (!style) return false;
      if (style.clip === 'rect(0px, 0px, 0px, 0px)') return true;
      if (style.clipPath && style.clipPath !== 'none') return true;
      return false;
    };

    // 只提取当前元素直属文本节点，避免把父容器里其他隐藏或无关文本一起带出来。
    const getDirectVisibleText = (el) => {
      if (!el?.childNodes?.length) return '';
      const raw = Array.from(el.childNodes)
        .filter((node) => node?.nodeType === window.Node.TEXT_NODE)
        .map((node) => node.textContent || '')
        .join(' ');
      return tools.cleanText(raw);
    };

    const getVisibleElementText = (el) => {
      if (!el) return '';
      const directText = getDirectVisibleText(el);
      if (directText) return directText;
      const descendantCount = el.querySelectorAll ? el.querySelectorAll('*').length : 0;
      const rect = el.getBoundingClientRect?.();
      if (
        (el.childElementCount || 0) > 0 &&
        (descendantCount > 6 || (rect && (rect.width > 640 || rect.height > 240)))
      ) {
        return '';
      }
      const raw = typeof el.innerText === 'string' ? el.innerText : '';
      return tools.cleanText(raw);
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
          tools.removeNode(pop);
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

    const normalizeHoverText = (raw) => {
      const text = tools.cleanText(raw);
      if (text.length < MIN_HOVER_TEXT) return '';
      return text.length > MAX_HOVER_TEXT ? text.slice(0, MAX_HOVER_TEXT) : text;
    };

    const isHoverTextElement = (el) => {
      if (!el || el.nodeType !== 1) return false;
      if (tools.isEditable(el) || tools.isSkipNode(el)) return false;
      if (MEDIA_TAGS.has(String(el.tagName || '').toUpperCase())) return false;
      if (isHiddenLikeElement(el)) return false;
      return tools.isVisible(el);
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
      if (container?.nodeType === window.Node.TEXT_NODE) {
        const parent = container.parentElement;
        if (!parent || !isHoverTextElement(parent)) return null;
        const full = String(container.textContent || '');
        if (full.length >= MIN_HOVER_TEXT && full.length <= MAX_HOVER_TEXT) {
          return { text: tools.cleanText(full), el: parent };
        }
        const offset = Math.min(Math.max(range.startOffset || 0, 0), full.length);
        let start = offset;
        let end = offset;
        while (start > 0 && !/[\n。！？!?；;]/.test(full[start - 1])) start -= 1;
        while (end < full.length && !/[\n。！？!?；;]/.test(full[end])) end += 1;
        const chunk = normalizeHoverText(full.slice(start, end));
        if (chunk) return { text: chunk, el: parent };
      }
      if (container?.nodeType === 1 && isHoverTextElement(container)) {
        const text = normalizeHoverText(getVisibleElementText(container));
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
        if (isHoverTextElement(child)) {
          const text = normalizeHoverText(getVisibleElementText(child));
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
      if (!target || tools.isEditable(target) || tools.isSkipNode(target)) return null;
      const candidates = [];
      const seen = new Set();
      const stack = typeof document.elementsFromPoint === 'function'
        ? document.elementsFromPoint(x, y)
        : [document.elementFromPoint(x, y)].filter(Boolean);

      for (const el of stack) {
        if (!isHoverTextElement(el)) continue;
        pushHoverCandidate(candidates, seen, el, getVisibleElementText(el));
      }

      const caretInfo = getTextFromCaretAtPoint(x, y);
      if (caretInfo) pushHoverCandidate(candidates, seen, caretInfo.el, caretInfo.text);

      let node = target.nodeType === 1 ? target : target.parentElement;
      for (let i = 0; node && i < 6; i += 1, node = node.parentElement) {
        if (!isHoverTextElement(node)) continue;
        pushHoverCandidate(candidates, seen, node, getVisibleElementText(node));
      }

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

    const handleMouseMove = (event) => {
      latestMouseX = event.clientX;
      latestMouseY = event.clientY;
      latestMouseTarget = event.target;
      window.clearTimeout(hoverTimer);
      const target = event.target;
      const hoverInfo = pickHoverInfoAtPoint(event.clientX, event.clientY, target);
      const text = hoverInfo?.text || '';
      if (!text || text === lastHoverKey || window.getSelection?.().toString()) return;
      hoverTimer = window.setTimeout(async () => {
        if (!hoverInfo?.el?.isConnected) return;
        if (tools.isVisible?.(hoverInfo.el) === false) return;
        await tools.fetchBrowserSettings?.().catch(() => {});
        if (tools.isTextTranslateEnabled && !tools.isTextTranslateEnabled()) return;
        lastHoverKey = text;
        const cacheKey = text.slice(0, 260);
        const cached = state.hoverCache.get(cacheKey);
        stopHoverResultWatcher();
        const originX = event.clientX;
        const originY = event.clientY;
        const pop = tools.showPopover({ x: originX + 12, y: originY + 16, text: cached || '翻译中...' });
        if (cached) {
          keepHoverResultUntilMouseLeaves(pop, originX, originY, hoverInfo.el);
          return;
        }
        try {
          const res = await tools.translateText(text, { sourceType: 'hover' });
          const translated = tools.cleanText(res?.data?.translatedText || res?.data?.translatedContent);
          if (translated) state.hoverCache.set(cacheKey, translated);
          pop.textContent = translated || res?.msg || '翻译失败';
          if (translated) {
            keepHoverResultUntilMouseLeaves(pop, originX, originY, hoverInfo.el);
          } else {
            window.setTimeout(() => tools.removeNode(pop), HOVER_HIDE_AFTER_MOVE_MS);
          }
        } catch (error) {
          pop.textContent = error?.message || '翻译失败';
          window.setTimeout(() => tools.removeNode(pop), HOVER_HIDE_AFTER_MOVE_MS);
        }
      }, 1000);
    };

    const init = () => {
      document.addEventListener('mousemove', handleMouseMove, true);
    };

    const destroy = () => {
      document.removeEventListener('mousemove', handleMouseMove, true);
      stopHoverResultWatcher();
      window.clearTimeout(hoverTimer);
    };

    return {
      init,
      destroy,
    };
  }

  const selectionController = createSelectionActionsController();
  const hoverController = createHoverTranslateController();

  const init = () => {
    if (initialized) return;
    initialized = true;
    selectionController.init();
    hoverController.init();
  };

  const destroy = () => {
    if (!initialized) return;
    initialized = false;
    selectionController.destroy();
    hoverController.destroy();
  };

  return {
    init,
    destroy,
  };
}

module.exports = {
  createBrowserTextSelectionHoverController,
};
