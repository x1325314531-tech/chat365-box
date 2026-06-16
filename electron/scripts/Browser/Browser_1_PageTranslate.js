(() => {
  const ctx = window.__chat365_browser_ctx;
  if (!ctx?.ipc || window.__chat365_browser_state?.pageTranslateBound) return;
  const state = (window.__chat365_browser_state = window.__chat365_browser_state || {});
  state.pageTranslateBound = true;
  state.pageOriginals = state.pageOriginals || new WeakMap();

  const MIN_TEXT_LEN = 2;
  const MAX_NODE_TEXT_LEN = 800;
  const MAX_PAGE_NODES = 180;

  const isGoodText = (text) => {
    const s = ctx.cleanText(text);
    if (s.length < MIN_TEXT_LEN || s.length > MAX_NODE_TEXT_LEN) return false;
    if (/^[\d\s.,:;!?()[\]{}'"“”‘’\-_/\\|+*=<>@#$%^&~`]+$/.test(s)) return false;
    return /[A-Za-z\u00c0-\u024f\u0400-\u04ff\u3040-\u30ff\uac00-\ud7af\u4e00-\u9fff]/.test(s);
  };

  const collectTextNodes = () => {
    const nodes = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node?.parentElement || ctx.isSkipNode(node) || ctx.isEditable(node.parentElement)) {
          return NodeFilter.FILTER_REJECT;
        }
        if (!ctx.isVisible(node.parentElement)) return NodeFilter.FILTER_REJECT;
        return isGoodText(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });
    while (nodes.length < MAX_PAGE_NODES) {
      const node = walker.nextNode();
      if (!node) break;
      nodes.push(node);
    }
    return nodes;
  };

  const translatePage = async () => {
    await ctx.fetchBrowserSettings?.().catch(() => {});
    if (ctx.isTextTranslateEnabled && !ctx.isTextTranslateEnabled()) {
      ctx.notify('文本翻译已关闭', 'is-warning');
      return;
    }
    const nodes = collectTextNodes();
    if (!nodes.length) {
      ctx.notify('没有找到可翻译文本', 'is-warning');
      return;
    }
    const progress = ctx.showPopover({
      x: window.innerWidth - 260,
      y: 18,
      text: `页面翻译中... 0/${nodes.length}`,
    });
    const items = nodes.map((node, index) => {
      const original = ctx.cleanText(node.nodeValue);
      if (!state.pageOriginals.has(node)) state.pageOriginals.set(node, original);
      return { id: String(index), content: original, sourceType: 'page' };
    });

    try {
      const res = await ctx.invokeBrowserCtr('translateBatch', {
        sourceType: 'page',
        items,
      });
      const resultMap = new Map((res?.data || []).map((item) => [String(item.id), item]));
      let done = 0;
      nodes.forEach((node, index) => {
        const item = resultMap.get(String(index));
        const translated = ctx.cleanText(item?.translatedText);
        if (item?.success && translated) {
          node.nodeValue = translated;
          done += 1;
        }
      });
      progress.textContent = `页面翻译完成 ${done}/${nodes.length}`;
      window.setTimeout(() => ctx.removeNode(progress), 1800);
    } catch (error) {
      progress.textContent = `页面翻译失败：${error?.message || error}`;
      window.setTimeout(() => ctx.removeNode(progress), 2600);
    }
  };

  ctx.restorePageTranslate = () => {
    const nodes = collectTextNodes();
    nodes.forEach((node) => {
      const original = state.pageOriginals.get(node);
      if (original) node.nodeValue = original;
    });
  };

  ctx.ipc.on('browser-page-translate', () => {
    translatePage().catch((error) => ctx.notify(error?.message || '页面翻译失败', 'is-danger'));
  });
})();
