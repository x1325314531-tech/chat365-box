(() => {
  const ctx = window.__chat365_browser_ctx;
  if (!ctx?.ipc || window.__chat365_browser_state?.imageTranslateBound) return;
  const state = (window.__chat365_browser_state = window.__chat365_browser_state || {});
  state.imageTranslateBound = true;

  const MIN_SIZE = 80;
  let currentImg = null;
  let hideTimer = null;

  const getImageSize = (img) => {
    const rect = img?.getBoundingClientRect?.();
    const w = Number(
      img?.naturalWidth || img?.width || Math.round(rect?.width || 0) || 0
    );
    const h = Number(
      img?.naturalHeight || img?.height || Math.round(rect?.height || 0) || 0
    );
    return { w, h };
  };

  const imageSizeOk = (img) => {
    const { w, h } = getImageSize(img);
    return w > MIN_SIZE && h > MIN_SIZE;
  };

  const pointInRect = (x, y, rect) =>
    !!rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

  /**
   * BBC 等站点常见结构：
   * - <a><div ImageCard><img></div></div>，img 非 event.target
   * - ImageCard 内 img 上叠 content-type-label/play 图标层，elementFromPoint 只命中 overlay
   */
  const findHoverImage = (event) => {
    const x = event?.clientX;
    const y = event?.clientY;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;

    const hitEls = document.elementsFromPoint
      ? document.elementsFromPoint(x, y)
      : [document.elementFromPoint(x, y)].filter(Boolean);

    for (const el of hitEls) {
      if (el?.matches?.('[data-chat365-browser-ui="1"]')) return currentImg;
      if (el?.tagName === 'IMG') return el;
    }

    const roots = new Set(hitEls);
    let node = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
    for (let depth = 0; node && depth < 14; depth += 1, node = node.parentElement) {
      roots.add(node);
    }

    for (const root of roots) {
      if (!root?.querySelectorAll) continue;
      const imgs = root.tagName === 'IMG' ? [root] : root.querySelectorAll('img');
      for (const img of imgs) {
        const rect = img.getBoundingClientRect?.();
        if (rect && rect.width > MIN_SIZE && rect.height > MIN_SIZE && pointInRect(x, y, rect)) {
          return img;
        }
      }
    }
    return null;
  };

  const imageToDataUrl = (img) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const g = canvas.getContext('2d');
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png');
    } catch (_) {
      return '';
    }
  };

  const positionButton = () => {
    const btn = state.imageButton;
    if (!btn || !currentImg?.isConnected) return;
    const rect = currentImg.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const left = rect.right - (btnRect.width || 44) - 6;
    const top = rect.bottom - (btnRect.height || 26) - 6;
    btn.style.left = `${Math.max(8, Math.min(left, window.innerWidth - (btnRect.width || 44) - 8))}px`;
    btn.style.top = `${Math.max(8, Math.min(top, window.innerHeight - (btnRect.height || 26) - 8))}px`;
  };

  const ensureButton = () => {
    if (state.imageButton) return state.imageButton;
    ctx.ensureStyle();
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chat365-browser-img-btn';
    btn.setAttribute('data-chat365-browser-ui', '1');
    btn.textContent = '翻译';
    btn.addEventListener('mouseenter', () => window.clearTimeout(hideTimer));
    btn.addEventListener('mouseleave', hideButton);
    btn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const img = currentImg;
      if (!img) return;
      btn.textContent = '翻译中...';
      const rect = img.getBoundingClientRect();
      try {
        const imageData = imageToDataUrl(img);
        const imageUrl = String(img.currentSrc || img.src || '').trim();
        const res = await ctx.invokeBrowserCtr('translateImage', {
          imageData,
          imageUrl,
          imageSrc: imageUrl,
          alt: img.alt || '',
        });
        const translated = ctx.cleanText(res?.data?.translatedText || res?.data?.translatedContent);
        ctx.showPopover({
          x: rect.left,
          y: Math.min(rect.bottom + 8, window.innerHeight - 80),
          text: translated || res?.msg || '图片翻译失败',
        });
      } catch (error) {
        ctx.showPopover({ x: rect.left, y: rect.bottom + 8, text: error?.message || '图片翻译失败' });
      } finally {
        btn.textContent = '翻译';
      }
    });
    document.body.appendChild(btn);
    state.imageButton = btn;
    return btn;
  };

  function hideButton() {
    window.clearTimeout(hideTimer);
    ctx.removeNode(state.imageButton);
    state.imageButton = null;
    currentImg = null;
  }

  document.addEventListener('chat365-browser-hide-floats', hideButton, true);

  const showButtonForImage = (img) => {
    if (!img || !imageSizeOk(img) || ctx.isSkipNode(img) || ctx.isVisible?.(img) === false) return;
    ctx.fetchBrowserSettings?.().then((settings) => {
      if (settings && settings.featureToggles?.enableImageTranslate === false) return;
      if (!img.isConnected) return;
      currentImg = img;
      window.clearTimeout(hideTimer);
      const btn = ensureButton();
      btn.style.display = 'block';
      positionButton();
      ctx.markTranslateFloatVisible?.();
    }).catch(() => {});
  };

  document.addEventListener('mouseover', (event) => {
    const img = findHoverImage(event);
    if (!img) return;
    if (!imageSizeOk(img)) {
      if (!img.complete) {
        img.addEventListener('load', () => showButtonForImage(img), { once: true });
      }
      return;
    }
    showButtonForImage(img);
  }, true);

  document.addEventListener('mousemove', (event) => {
    if (currentImg) return;
    const img = findHoverImage(event);
    if (!img || !imageSizeOk(img)) return;
    showButtonForImage(img);
  }, true);

  document.addEventListener('mouseout', (event) => {
    if (!currentImg) return;
    const next = event.relatedTarget;
    if (next?.closest?.('[data-chat365-browser-ui="1"]')) return;
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      hideTimer = null;
      const hoverImg = findHoverImage(event);
      if (hoverImg === currentImg) return;
      const overUi = document.elementFromPoint(event.clientX, event.clientY)
        ?.closest?.('[data-chat365-browser-ui="1"]');
      if (overUi) return;
      hideButton();
    }, 60);
  }, true);
})();
