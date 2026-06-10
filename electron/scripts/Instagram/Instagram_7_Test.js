/**
 * (() => { ... })();先定义一个匿名函数 () => { ... } ；立刻执行它（最后的 ();）；是一个自执行函数，用于创建一个独立的作用域，避免全局污染。
 * 每个拆分文件自己是独立作用域，互不干扰；共享内容通过你现在的 window.__chat365_instagram_ctx 显式传递。
 */
(() => {
  const ctx = window.__chat365_instagram_ctx;//序号1-9业务逻辑的固定代码
  if (!ctx?.ipc) return;//序号1-9业务逻辑的固定代码
  if (window._state_instagram_?.testBound) return;//序号1-9业务逻辑的固定代码
  (window._state_instagram_ = window._state_instagram_ || {}).testBound = true;//序号1-9业务逻辑的固定代码
  const ipc = ctx.ipc;//序号1-9业务逻辑的固定代码

  
  const getPageMeta = () => ({
    href: window.location.href || '',
    title: document.title || '',
    language: navigator.language || '',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || '', 
  });
  ctx.getPageMeta = getPageMeta;
 
  const runControllerEchoTestOnce = async () => {
    if (window._state_instagram_?.controllerEchoTested) return;
    (window._state_instagram_ = window._state_instagram_ || {}).controllerEchoTested = true;
    try {
      const res = await ctx.invokeWithPlatform('controller.translateWorkCtr.echo', {
        source: 'electron/scripts/Instagram/Instagram_1_Bootstrap.js',
        triggeredAt: Date.now(),
      });
      console.log('[Instagram_1_Bootstrap] controller.translateWorkCtr.echo:', res);
    } catch (error) {
      console.error('[Instagram_1_Bootstrap] controller.translateWorkCtr.echo failed:', error);
    }
  };
  ctx.runControllerEchoTestOnce = runControllerEchoTestOnce;




 
    // if (!window.SCRM_BLOB_MAP) {
    //     window.SCRM_BLOB_MAP = new Map();
    //     const originalCreateObjectURL = window.URL.createObjectURL;
    //     window.URL.createObjectURL = function (obj) {
    //         const url = originalCreateObjectURL(obj);
    //         if (obj instanceof Blob && (obj.type.includes('audio') || obj.type.includes('image'))) {
    //             if (window.SCRM_BLOB_MAP.size >= 150) {
    //                 const oldestKey = window.SCRM_BLOB_MAP.keys().next().value;
    //                 window.SCRM_BLOB_MAP.delete(oldestKey);
    //             }
    //             window.SCRM_BLOB_MAP.set(url, obj);
    //         }
    //         return url;
    //     };
    //     const originalRevokeObjectURL = window.URL.revokeObjectURL;
    //     window.URL.revokeObjectURL = function(url) {
    //         if (window.SCRM_BLOB_MAP.has(url)) window.SCRM_BLOB_MAP.delete(url);
    //         alert(url);
    //         return originalRevokeObjectURL(url);
    //     };
    //     const originalPlay = window.HTMLAudioElement.prototype.play;
    //     window.HTMLAudioElement.prototype.play = function() {
    //         // window.dispatchEvent(new CustomEvent('scrm-instagram-audio-play-triggered', { detail: { url: this.src } }));
    //         alert(this.src);
    //         return originalPlay.apply(this, arguments);
    //     };
    // }
 
  
})();

