/**
 * Messenger 会话上下文同步：切换线程 / URL 与列表 DOM 变化时上报 `chat-id-change`，供外壳用户画像。
 * 主键使用「会话线程 ID（ChatId）」：可从地址栏与 `a[href*="/messages/t/"]` / e2ee 解析，维护成本低于资料页 friendId。
 * 保存画像后 `update-contact-nickname` 的 `phone` 与本地 threadId 对齐，用于刷新侧栏昵称与聊天区标题。
 */
(() => {
  const ctx = window.__chat365_fb_ctx;
  if (!ctx?.ipc) return;
  if (window._state_fb_?.friendAlterBound) return;
  (window._state_fb_ = window._state_fb_ || {}).friendAlterBound = true;
  const ipc = ctx.ipc;

  let lastSig = '';

  // 读取当前 Messenger 会话线程 ID（与地址栏数字段一致），供去重签名 sig 使用。
  const readContext = () => {
    const getThread =
      typeof ctx.getContent_ChatId_CurrentChat === 'function' ? ctx.getContent_ChatId_CurrentChat : () => '';
    const threadId = String(getThread() || '').trim();
    return { threadId, sig: threadId };
  };

  // 线程变化时向主进程上报 chat-id-change，conversationId 使用线程 ChatId，供 FaceBook.vue / 用户画像同步。
  const emitChatIdChangeIfNeeded = () => {
    const { threadId, sig } = readContext();
    if (sig === lastSig) return;
    lastSig = sig;
    const conversationId = threadId || '';
    try {
      ipc.send('chat-id-change', {
        chatId: conversationId,
        conversationId: conversationId,
      });
    } catch (_) {}
  };

  // 200ms 防抖：路由与 MutationObserver 高频触发时合并为一次上报，减轻 IPC 与主窗口压力。
  const scheduleEmit = (() => {
    let t = 0;
    // 防抖执行体：每次调用重置计时，200ms 内无新事件再调用 emitChatIdChangeIfNeeded。
    return () => {
      if (t) window.clearTimeout(t);
      t = window.setTimeout(() => {
        t = 0;
        emitChatIdChangeIfNeeded();
      }, 200);
    };
  })();

  // 浏览器路由或 SPA 派发自定义事件时触发调度，间接检测 URL 线程切换。
  const onRouteMaybe = () => scheduleEmit();
  window.addEventListener('popstate', onRouteMaybe, { passive: true });
  window.addEventListener('hashchange', onRouteMaybe, { passive: true });
  window.addEventListener('pageshow', onRouteMaybe, { passive: true });
  window.addEventListener('chat365-fb-route-change', onRouteMaybe, { passive: true });

  // 监听 href/class 等变化；同 URL 下切换会话或列表补全时，线程 ID 可能晚于路由出现，用 DOM 兜底触发同步。
  try {
    // 子树变更时走同一套防抖，与路由监听共用 scheduleEmit。
    const mo = new MutationObserver(() => scheduleEmit());
    const root = document.documentElement || document.body;
    if (root) {
      mo.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['href', 'class'],
      });
    }
  } catch (_) {}

  // 用户画像保存后：与 FaceBook_4 列表规则一致——「备注（系统昵称）」+ 列表项属性；当前会话则同步标题。
  try {
    if (window.electronAPI?.ipcRenderer?.on) {
      window.electronAPI.ipcRenderer.on('update-contact-nickname', (_event, data) => {
        const platform = String(data?.platform || '').trim();
        if (platform !== 'FaceBook') return;
        const phone = String(data?.phone || '').trim();
        const appId = String(data?.appId || phone || '').trim();
        const nickname = String(data?.nickname || '').trim();
        if (!phone || !nickname) return;
        try {
          ctx
            .invokeWithPlatform('controller.facebookCtr.upsertFbUserPersonaNickName', {
              appId,
              nickName: nickname,
            })
            .catch(() => {});
        } catch (_) {}
        const { threadId } = readContext();
        const tid =
          (typeof ctx.fbFriendListExtractThreadIdFromLocation === 'function' &&
            String(ctx.fbFriendListExtractThreadIdFromLocation() || '').trim()) ||
          threadId;
        if (!tid || String(tid) !== phone) return;
        const findAnchor = ctx.fbFriendListFindListAnchorByThreadId;
        const anchor = typeof findAnchor === 'function' ? findAnchor(String(tid)) : null;
        if (anchor && typeof ctx.fbFriendListApplyPersonaLabelToItem === 'function') {
          ctx.fbFriendListApplyPersonaLabelToItem(anchor, phone, nickname);
          return;
        }
        const syncHeader = ctx.fbFriendListSyncChatHeaderNickname;
        if (typeof syncHeader === 'function') syncHeader(nickname);
      });
    }
  } catch (_) {}

  // 首屏延迟补跑一次：Messenger 主区与 URL 就绪较晚，避免初次进入会话漏报 chat-id-change。
  // 将防抖函数挂到 ctx，便于调试或其它脚本在已知线程变化后主动 scheduleEmit()。
  window.setTimeout(() => emitChatIdChangeIfNeeded(), 1200);
  ctx.fbFriendAlterScheduleChatContextSync = scheduleEmit;
})();
