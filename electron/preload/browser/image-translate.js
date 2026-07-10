'use strict';

function createBrowserImageTranslateController(deps = {}) {
  const { window, document, tools } = deps;

  let currentImg = null;
  let hideTimer = null;
  let initialized = false;

  const MIN_SIZE = 50;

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
    const btn = tools.state.imageButton;
    if (!btn || !currentImg?.isConnected) return;
    const rect = currentImg.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const left = rect.right - (btnRect.width || 44) - 6;
    const top = rect.bottom - (btnRect.height || 26) - 6;
    btn.style.left = `${Math.max(8, Math.min(left, window.innerWidth - (btnRect.width || 44) - 8))}px`;
    btn.style.top = `${Math.max(8, Math.min(top, window.innerHeight - (btnRect.height || 26) - 8))}px`;
  };

  const hideButton = () => {
    window.clearTimeout(hideTimer);
    tools.removeNode(tools.state.imageButton);
    tools.state.imageButton = null;
    currentImg = null;
  };

  const ensureButton = () => {
    if (tools.state.imageButton) return tools.state.imageButton;
    tools.ensureStyle();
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
        const res = await tools.invokeBrowserCtr('translateImage', {
          imageData,
          imageUrl,
          imageSrc: imageUrl,
          alt: img.alt || '',
        });
        const translated = tools.cleanText(res?.data?.translatedText || res?.data?.translatedContent);
        tools.showPopover({
          x: rect.left,
          y: Math.min(rect.bottom + 8, window.innerHeight - 80),
          text: translated || res?.msg || '图片翻译失败',
        });
      } catch (error) {
        tools.showPopover({ x: rect.left, y: rect.bottom + 8, text: error?.message || '图片翻译失败' });
      } finally {
        btn.textContent = '翻译';
      }
    });
    document.body.appendChild(btn);
    tools.state.imageButton = btn;
    return btn;
  };

  const showButtonForImage = (img) => {
    if (!img || !imageSizeOk(img) || tools.isSkipNode(img) || tools.isVisible?.(img) === false) return;
    tools.fetchBrowserSettings?.().then((settings) => {
      if (settings && settings.featureToggles?.enableImageTranslate === false) return;
      if (tools.isImageTranslateEnabled && !tools.isImageTranslateEnabled()) return;
      if (!img.isConnected) return;
      currentImg = img;
      window.clearTimeout(hideTimer);
      const btn = ensureButton();
      btn.style.display = 'block';
      positionButton();
      tools.markTranslateFloatVisible?.();
    }).catch(() => {});
  };

  const handleHideFloats = () => {
    hideButton();
  };

  const handleMouseOver = (event) => {
    const img = findHoverImage(event);
    if (!img) return;
    if (!imageSizeOk(img)) {
      if (!img.complete) {
        img.addEventListener('load', () => showButtonForImage(img), { once: true });
      }
      return;
    }
    showButtonForImage(img);
  };

  const handleMouseMove = (event) => {
    if (currentImg) return;
    const img = findHoverImage(event);
    if (!img || !imageSizeOk(img)) return;
    showButtonForImage(img);
  };

  const handleMouseOut = (event) => {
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
  };

  const init = () => {
    if (initialized) return;
    initialized = true;
    document.addEventListener('chat365-browser-hide-floats', handleHideFloats, true);
    document.addEventListener('mouseover', handleMouseOver, true);
    document.addEventListener('mousemove', handleMouseMove, true);
    document.addEventListener('mouseout', handleMouseOut, true);
  };

  const destroy = () => {
    if (!initialized) return;
    initialized = false;
    document.removeEventListener('chat365-browser-hide-floats', handleHideFloats, true);
    document.removeEventListener('mouseover', handleMouseOver, true);
    document.removeEventListener('mousemove', handleMouseMove, true);
    document.removeEventListener('mouseout', handleMouseOut, true);
    hideButton();
  };

  return {
    init,
    destroy,
  };
}

module.exports = {
  createBrowserImageTranslateController,
};
