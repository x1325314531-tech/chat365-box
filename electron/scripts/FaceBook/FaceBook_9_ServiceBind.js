(() => {//9_ServiceBind.js 是最后加载的“总装配/总绑定文件”。它本身不实现具体业务，而是把前面拆好的模块统一启动起来。
  const ctx = window.__chat365_fb_ctx;//序号1-9业务逻辑的固定代码
  if (!ctx?.ipc) return;//序号1-9业务逻辑的固定代码
  if (window._state_fb_?.servicesBound) return;//序号1-9业务逻辑的固定代码
  (window._state_fb_ = window._state_fb_ || {}).servicesBound = true;//序号1-9业务逻辑的固定代码
  const ipc = ctx.ipc;//序号1-9业务逻辑的固定代码

  let servicesStarted = false;
  const startServices = () => {
    if (servicesStarted) return;
    servicesStarted = true;
    ctx.runLocationMonitorOnPageReady?.();//?.()存在且是可调用的，不存在跳过
    ctx.runProfileSyncOnPageReady?.();
    ctx.runControllerEchoTestOnce?.();
    ctx.injectUiMutilSelecter?.();//?.()存在且是可调用的，不存在跳过
    ctx.setupMessageTranslationUi?.();
  }; 

  const startServicesWhenPageReady = () => {
    if (document.readyState === 'complete') {
      window.setTimeout(startServices, 2000);
      return; 
    }
    window.addEventListener(
      'load',
      () => {
        window.setTimeout(startServices, 2000);
      },
      { once: true }
    );
  };
  startServicesWhenPageReady();

  ipc.on('facebook-location-monitor', async () => {
    try {
      const pageMeta = ctx.getPageMeta?.() || {};
      const geo = await ctx.runLocationMonitorFlow?.();
      const content = [
        '状态：成功',
        `IP：${geo?.ip || '-'}`,
        `国家/地区：${geo?.country || '-'}`,
        `城市：${geo?.city || '-'}`,
        `经纬度：${geo?.latitude || '-'}, ${geo?.longitude || '-'}`,
        `时区：${geo?.timezone || '-'}`,
        `语言：${geo?.languages || '-'}`,
        `来源：${geo?.url || '-'}`,
        '',
        `页面标题：${pageMeta.title || '-'}`,
        `页面地址：${pageMeta.href || '-'}`,
        `页面语言：${pageMeta.language || '-'}`,
        `页面时区：${pageMeta.timeZone || '-'}`,
      ].join('\n');
      await window._sys_show_dialog_confirm_('定位监听结果', content);
    } catch (error) {
      await window._sys_show_dialog_confirm_('定位监听失败', error?.message || '未知错误');
    }
  });

  ipc.on('facebook-behavior-monitor', async () => {
    try {
      const parseFriendIdFromMessengerE2eeUrl = (href) => {
        if (!href || typeof href !== 'string') return null;
        try {
          const pathname = new URL(href, window.location.origin).pathname || '';
          const m = pathname.match(/\/messages\/e2ee\/t\/(\d+)/);
          if (!m) return null;
          const n = Number(m[1]);
          return Number.isFinite(n) ? n : null;
        } catch {
          return null;
        }
      };
      const parseUserIdFromFbPageHtml = (html) => {
        if (!html || typeof html !== 'string') return null;
        const m = html.match(/"USER_ID"\s*:\s*"(\d+)"/);
        if (!m) return null;
        const n = Number(m[1]);
        return Number.isFinite(n) ? n : null;
      };

      const href = window.location.href || '';
      const friendId = parseFriendIdFromMessengerE2eeUrl(href);
      const userId = parseUserIdFromFbPageHtml(document.documentElement?.innerHTML || '');

      const activeElement = document.activeElement;
      const activeTag = activeElement?.tagName || '';
      const activeText = (activeElement?.innerText || activeElement?.value || '').slice(0, 120);
      
      const content = [
        `URL：${href || '-'}`,
        `friendId：${friendId != null ? friendId : '-'}`,
        `userId：${userId != null ? userId : '-'}`,
        `页面标题：${document.title || '-'}`,
        `来源页：${document.referrer || '-'}`,
        `页面可见性：${document.visibilityState || '-'}`,
        `浏览器语言：${navigator.language || '-'}`,
        `当前焦点标签：${activeTag || '-'}`,
        `焦点文本片段：${activeText || '-'}`,
        `UserAgent：${navigator.userAgent || '-'}`,
        `采集时间：${new Date().toISOString()}`,
      ].join('\n');
      await window._sys_show_dialog_confirm_('行为监听结果', content);
    } catch (error) {
      await window._sys_show_dialog_confirm_('行为监听失败', error?.message || '未知错误');
    }
  });

  ipc.on('facebook-auto-handle', async () => {
    try {
      const root = document.body || document.documentElement;
      const isApplied = root.getAttribute('data-facebook-auto-test') === '1';
      if (isApplied) {
        root.removeAttribute('data-facebook-auto-test');
        root.style.backgroundColor = '';
        root.style.color = '';
        await window._sys_show_dialog_confirm_('自动处理结果', '已恢复默认样式');
        return;
      }
      root.setAttribute('data-facebook-auto-test', '1');
      root.style.backgroundColor = '#101828';
      root.style.color = '#67e8f9';
      await window._sys_show_dialog_confirm_('自动处理结果', '已应用测试样式：深色背景 + 亮色字体');
    } catch (error) {
      await window._sys_show_dialog_confirm_('自动处理失败', error?.message || '未知错误');
    }
  });

  /** 调试：请求主进程按当前 URL 重新执行 execute-js-operation 注入链（与首次加载一致）。 */
  ipc.on('facebook-debug-reinject-scripts', () => {
    try {
      // 一键清理统一状态与旧上下文，保证重新注入时各分片能重新执行绑定。
      delete window._state_fb_;
      delete window.__chat365_fb_ctx;
      const url = window.location.href;
      if (url && url !== 'about:blank') {
        ipc.send('execute-js-operation', url);
      }
    } catch (_) {}
  });
})();

