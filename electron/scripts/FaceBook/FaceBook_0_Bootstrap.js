/**
 * (() => { ... })();先定义一个匿名函数 () => { ... } ；立刻执行它（最后的 ();）；是一个自执行函数，用于创建一个独立的作用域，避免全局污染。
 * 每个拆分文件自己是独立作用域，互不干扰；共享内容通过你现在的 window.__chat365_fb_ctx 显式传递。
 * 按序号顺序执行，如0-9顺序执行
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  if (window._state_fb_?.bootstrap) return;
  (window._state_fb_ = window._state_fb_ || {}).bootstrap = true;

  const ipc = window.electronAPI.ipcRenderer;

  const ctx = (window.__chat365_fb_ctx = window.__chat365_fb_ctx || {}); 
  ctx.ipc = ipc;
  console.log('！！！！！！！！！！成功注入！！！！！');  

  /** 通用判断：去空白后是否纯数字。 */
  const isPureNumberText = (text) => /^\d+$/.test(String(text || '').trim());
  /** 通用判断：去空白后是否纯表情。 */
  const isPureEmojiText = (text) => {
    const compact = String(text || '').trim().replace(/\s+/g, '');
    if (!compact) return false;
    const pureEmojiPattern = /^(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?)*)+$/u;
    return pureEmojiPattern.test(compact);
  };
  /** 通用判断：该文本是否应跳过翻译（纯数字或纯表情）。 */
  const shouldSkipTranslateContent = (text) => {
    const trimmed = String(text || '').trim();
    if (!trimmed) return false;
    return isPureNumberText(trimmed) || isPureEmojiText(trimmed);
  };
  ctx.isPureNumberText = isPureNumberText;
  ctx.isPureEmojiText = isPureEmojiText;
  ctx.shouldSkipTranslateContent = shouldSkipTranslateContent;

  /** 启动自检：通知主进程确保翻译配置存在（config 键 translateConfigNewV2）；若缺失则写入默认配置。 */
  const initCtrOnWebStartup = async () => {
    try {
      await ipc.invoke('controller.facebookCtr.initCtrOnWebStartup', {
        source: 'electron/scripts/FaceBook/FaceBook_0_Bootstrap.js',
        triggeredAt: Date.now(),
      });
    } catch (error) {
      console.error('[FaceBook_0_Bootstrap] ensure translate config failed:', error);
    }
  };
  initCtrOnWebStartup();
  /** 获取 Messenger 主输入区容器（Thread composer），尽量兼容不同语言/布局。 */
  const getThreadComposer = () =>
    document.querySelector('div[aria-label="Thread composer"]') ||
    document.querySelector('[aria-label="Thread composer"]') ||
    document.querySelector('div[aria-label="Message composer"]') ||
    document.querySelector('[aria-label="Message composer"]');
  ctx.getThreadComposer = getThreadComposer;

  /** 当前会话输入框：优先 Thread composer 内，避免命中搜索框等其它 contenteditable。 */
  const getMessengerThreadTextbox = (sendBtnEl) => {
    const thread = getThreadComposer();
    if (!thread) return null;
    const tb = thread.querySelector('[role="textbox"][contenteditable="true"]');
    if (!tb) return null;
    if (sendBtnEl && typeof sendBtnEl.closest === 'function' && !thread.contains(sendBtnEl)) return null;
    return tb;
  };
  ctx.getMessengerThreadTextbox = getMessengerThreadTextbox;

  /**
   * 读取当前会话输入框文本：
   * 优先焦点元素；若无焦点则从发送按钮向上回溯定位输入框。
   */
  const getFacebookComposerText = (sendBtnEl) => {
    const normalize = (s) => String(s || '').replace(/\u200b/g, '').replace(/\r\n/g, '\n').trimEnd();
    const threadTb = getMessengerThreadTextbox(sendBtnEl);
    const active = document.activeElement;
    if (threadTb) {
      if (active && threadTb.contains(active) && active.isContentEditable) {
        return normalize(active.innerText || active.textContent);
      }
      return normalize(threadTb.innerText || threadTb.textContent);
    }
    if (active) {
      if (active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && active.type === 'text')) {
        return normalize(active.value);
      }
      if (active.isContentEditable) return normalize(active.innerText || active.textContent);
    }
    let node = sendBtnEl;
    for (let i = 0; i < 50 && node; i++) {
      const parent = node.parentElement;
      if (!parent) break;
      const tb = parent.querySelector('[role="textbox"][contenteditable="true"]');
      if (tb) return normalize(tb.innerText || tb.textContent);
      node = parent;
    }
    const fallback = document.querySelector('[role="textbox"][contenteditable="true"]');
    return fallback ? normalize(fallback.innerText || fallback.textContent) : '';
  };
  ctx.getFacebookComposerText = getFacebookComposerText;

  /** 定位当前会话输入框 DOM（用于写入翻译后的内容）。 */
  const getFacebookComposerElement = (sendBtnEl) => {
    const threadTb = getMessengerThreadTextbox(sendBtnEl);
    if (threadTb) return threadTb;
    const active = document.activeElement;
    if (active) {
      if (active.getAttribute?.('role') === 'textbox' && active.isContentEditable) return active;
      const inner = active.closest?.('[role="textbox"][contenteditable="true"]');
      if (inner) return inner;
    }
    let node = sendBtnEl;
    for (let i = 0; i < 50 && node; i++) {
      const parent = node.parentElement;
      if (!parent) break;
      const tb = parent.querySelector('[role="textbox"][contenteditable="true"]');
      if (tb) return tb;
      node = parent;
    }
    return document.querySelector('[role="textbox"][contenteditable="true"]');
  };
  ctx.getFacebookComposerElement = getFacebookComposerElement;

  /**
   * 将文本替换到 Messenger 输入框（getFacebookComposerElement）：
   * 优先使用 execCommand，失败时回退为 textContent + input 事件。
   */
  const replaceFacebookComposerText = (composerEl, text) =>
    new Promise((resolve) => {
      if (!composerEl) {
        resolve(false);
        return;
      }
      const nextText = String(text || '');
      // 超长文本直接走轻量写入，避免 contenteditable + execCommand 组合卡顿
      if (nextText.length > 1200) {
        composerEl.focus();
        while (composerEl.firstChild) {
          try {
            composerEl.removeChild(composerEl.firstChild);
          } catch (_) {
            break;
          }
        }
        composerEl.appendChild(document.createTextNode(nextText));
        composerEl.dispatchEvent(
          new InputEvent('input', { bubbles: true, data: nextText, inputType: 'insertText' })
        );
        resolve(true);
        return;
      }
      composerEl.focus();
      setTimeout(() => {
        try {
          document.execCommand('selectAll', false, null);
        } catch (_) {}
        setTimeout(() => {
          try {
            document.execCommand('delete', false, null);
          } catch (_) {}
          setTimeout(() => {
            try {
              document.execCommand('insertText', false, nextText);
            } catch (_) {
              while (composerEl.firstChild) {
                try {
                  composerEl.removeChild(composerEl.firstChild);
                } catch (_) {
                  break;
                }
              }
              composerEl.appendChild(document.createTextNode(nextText));
              composerEl.dispatchEvent(
                new InputEvent('input', { bubbles: true, data: nextText, inputType: 'insertText' })
              );
            }
            resolve(true);
          }, 50);
        }, 100);
      }, 150);
    });
  ctx.replaceFacebookComposerText = replaceFacebookComposerText;

  const clearComposerDomChildren = (composerEl) => {
    while (composerEl.firstChild) {
      try {
        composerEl.removeChild(composerEl.firstChild);
      } catch (_) {
        break;
      }
    }
  };

  // 轻量写入：跳过 execCommand 链路；先清空子节点再挂单一文本节点，避免与 React 内部草稿「拼接」
  const replaceFacebookComposerTextLight = (composerEl, text) =>
    new Promise((resolve) => {
      if (!composerEl) {
        resolve(false);
        return;
      }
      const nextText = String(text || '');
      const apply = () => {
        composerEl.focus();
        clearComposerDomChildren(composerEl);
        if (!nextText.length) {
          try {
            composerEl.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContent' }));
          } catch (_) {}
          resolve(true);
          return;
        }
        try {
          composerEl.dispatchEvent(
            new InputEvent('beforeinput', { bubbles: true, data: nextText, inputType: 'insertReplacementText' })
          );
        } catch (_) {}
        composerEl.appendChild(document.createTextNode(nextText));
        try {
          const range = document.createRange();
          range.selectNodeContents(composerEl);
          range.collapse(false);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
        } catch (_) {}
        composerEl.dispatchEvent(
          new InputEvent('input', { bubbles: true, data: nextText, inputType: 'insertReplacementText' })
        );
        resolve(true);
      };
      requestAnimationFrame(() => {
        requestAnimationFrame(apply);
      });
    });
  ctx.replaceFacebookComposerTextLight = replaceFacebookComposerTextLight;

  /** 判断当前焦点是否位于 Messenger 可编辑输入框内。 */
  const isMessengerComposerFocused = () => {
    const a = document.activeElement;
    if (!a) return false;
    if (a.getAttribute?.('role') === 'textbox' && a.isContentEditable) return true;
    return !!a.closest?.('[role="textbox"][contenteditable="true"]');
  };
  ctx.isMessengerComposerFocused = isMessengerComposerFocused;

  /** 同步 FaceBook 个人在线状态/头像到主进程（用于卡片状态更新）。 */
  const syncFaceBookProfileStatus = () => {
    try {
      const profileSvg = document.querySelector('svg[aria-label="Your profile"]');
      const avatarImage = profileSvg ? profileSvg.querySelector('image') : null;
      const avatarUrl = avatarImage?.getAttribute('xlink:href') || avatarImage?.getAttribute('href') || '';
      const isBlobAvatar = avatarUrl.startsWith('blob:');
      const isOnline = !!avatarUrl;
      if (!window.electronAPI?.sendMsg) return;
      window.electronAPI
        .sendMsg({
          platform: 'FaceBook',
          online: isOnline,
          avatarUrl: isBlobAvatar ? avatarUrl : avatarUrl,
          myPhone: '',
          unreadCount: 0,
        })
        .catch((error) => {
          console.error('[FaceBook_1_Bootstrap] sync profile status failed:', error);
        });
    } catch (error) {
      console.error('[FaceBook_1_Bootstrap] sync profile status error:', error);
    }
  };

  /** 页面就绪后延迟执行一次在线状态同步。 */
  const runProfileSyncOnPageReady = () => {
    const execute = () => {
      setTimeout(() => syncFaceBookProfileStatus(), 2000);
    };
    if (document.readyState === 'complete') {
      execute();
      return;
    }
    window.addEventListener('load', execute, { once: true });
  };
  ctx.runProfileSyncOnPageReady = runProfileSyncOnPageReady;
  
})();

