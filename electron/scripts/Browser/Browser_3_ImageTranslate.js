(() => {
  const ctx = window.__chat365_browser_ctx;
  if (!ctx?.ipc || window.__chat365_browser_state?.imageTranslateBound) return;
  const state = (window.__chat365_browser_state = window.__chat365_browser_state || {});
  state.imageTranslateBound = true;

  const MIN_SIZE = 80;
  let currentImg = null;
  let hideTimer = null;

  const imageSizeOk = (img) => {
    const w = Number(img?.naturalWidth || img?.width || 0);
    const h = Number(img?.naturalHeight || img?.height || 0);
    return w > MIN_SIZE && h > MIN_SIZE;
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

  document.addEventListener('mouseover', (event) => {
    const img = event.target?.closest?.('img');
    if (!img || !imageSizeOk(img) || ctx.isSkipNode(img)) return;
    ctx.fetchBrowserSettings?.().then((settings) => {
      if (settings && settings.featureToggles?.enableImageTranslate === false) return;
      currentImg = img;
      window.clearTimeout(hideTimer);
      const btn = ensureButton();
      btn.style.display = 'block';
      positionButton();
    }).catch(() => {});
  }, true);

  document.addEventListener('mouseout', (event) => {
    const img = event.target?.closest?.('img');
    if (!img || img !== currentImg) return;
    const next = event.relatedTarget;
    if (next?.closest?.('[data-chat365-browser-ui="1"]')) return;
    hideButton();
  }, true);

  document.addEventListener('scroll', positionButton, true);
  window.addEventListener('resize', positionButton, true);
})();
