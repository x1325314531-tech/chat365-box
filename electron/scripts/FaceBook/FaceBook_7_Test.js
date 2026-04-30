/**
 * (() => { ... })();先定义一个匿名函数 () => { ... } ；立刻执行它（最后的 ();）；是一个自执行函数，用于创建一个独立的作用域，避免全局污染。
 * 每个拆分文件自己是独立作用域，互不干扰；共享内容通过你现在的 window.__chat365_fb_ctx 显式传递。
 */
(() => {
  const ctx = window.__chat365_fb_ctx;//序号1-9业务逻辑的固定代码
  if (!ctx?.ipc) return;//序号1-9业务逻辑的固定代码
  if (window._state_fb_?.testBound) return;//序号1-9业务逻辑的固定代码
  (window._state_fb_ = window._state_fb_ || {}).testBound = true;//序号1-9业务逻辑的固定代码
  const ipc = ctx.ipc;//序号1-9业务逻辑的固定代码

  
  const getPageMeta = () => ({
    href: window.location.href || '',
    title: document.title || '',
    language: navigator.language || '',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || '', 
  });
  ctx.getPageMeta = getPageMeta;
 
  const runControllerEchoTestOnce = async () => {
    if (window._state_fb_?.controllerEchoTested) return;
    (window._state_fb_ = window._state_fb_ || {}).controllerEchoTested = true;
    try {
      const res = await ipc.invoke('controller.facebookCtr.echo', {
        source: 'electron/scripts/FaceBook/FaceBook_1_Bootstrap.js',
        triggeredAt: Date.now(),
      });
      console.log('[FaceBook_1_Bootstrap] controller.facebookCtr.echo:', res);
    } catch (error) {
      console.error('[FaceBook_1_Bootstrap] controller.facebookCtr.echo failed:', error);
    }
  };
  ctx.runControllerEchoTestOnce = runControllerEchoTestOnce;


  
})();

