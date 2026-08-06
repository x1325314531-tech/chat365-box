'use strict';

const PlatformInstagramCtrController = require('../controller/PlatformInstagramCtr');
require('../controller/personaImageTempFileCtr');
const { CHAT365_TABLES } = require('./database-schema');

/**
 * 窗口业务级 IPC 注册入口。
 * 该文件在 `windowReady` 阶段执行，注册的是偏“页面运行期/WebView/会话业务”能力，
 * 例如翻译、AI 对话、消息通知、用户画像、联系人同步、脚本注入等。这些通道通常依赖
 * 主窗口已完成加载、`viewsMap` 已建立、远程接口与业务上下文已可用，因此放在窗口就绪后
 * 再注册更安全；从长期演进看，这里的请求型通道更适合逐步收敛到 `controller.window.*`。
 */  

function ensureTempDir(fs, path, baseDir) {   
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true });
  }
  return baseDir;
}  

async function ensureKnownSessionTable(app, tableName) {
  const schema = CHAT365_TABLES?.[tableName];
  if (!schema || !app?.sdb) return;
  await app.sdb.syncTableStructure(tableName, schema.columns, schema.constraints || []);
}

/**
 * 根据 IPC 发送方 webContents.id 从运行时 viewsMap 反查 cardId 与 view。
 * event.sender.id 只标识当前 WebContentsView 实例，不能用 DB window_id 当唯一关联（刷新后易错绑其他 card）。
 */
function getCardIdBySenderId(app, senderId) {
  const processId = Number(senderId);
  if (!Number.isFinite(processId) || !app?.viewsMap?.size) {
    return null;
  }
  for (const [cardId, view] of app.viewsMap) {
    if (!view?.webContents || view.webContents.isDestroyed()) continue;
    if (view.webContents.id === processId) {//注意webContents.id 不是唯一，刷新时候可能会变化！
      return { cardId, view };
    }
  }
  return null;
}

/** viewsMap 反查 cardId 后，按 card_id 主键从 DB 取卡片记录 */
async function getCardBySenderId(app, senderId) {
  const matched = getCardIdBySenderId(app, senderId);
  if (!matched) return null;
  return app.sdb.selectOne('cards', { card_id: matched.cardId });
}

let isWindowReadyIpcRegistered = false;

function registerWindowReadyIpc({
  Log,
  app,
  ipcMain,
  fs,
  path,
  scriptsDir,
  getMainWindow,
  getUserService,
  getConfigJsonStorage,
  translateText,
  checkSensitiveContent,
  translateImage,
  translateVoice,
  getTenantSetting,
  syncNewFan,
  batchAddFans,
  getHeavyFans,
  agentChat,
  agentChatTranslate,
}) {
  if (isWindowReadyIpcRegistered) {
    Log.warn('⚠️ [registerWindowReadyIpc] 已注册过，跳过重复注册');
    return;
  }
  isWindowReadyIpcRegistered = true;

  const { getSessionGeoProviderDefs } = require('../utils/NetGetIpGeoProviders');
  const platformInstagramCtr = new PlatformInstagramCtrController();

  ipcMain.handle('translate-text', async (event, args) => {
    const { text, local, target, platform } = args;
    return translateText(text, local, target, platform);
  });

  ipcMain.handle('check-sensitive-content', async (event, args) => {
    const { content, tenantConfig } = args;
    return checkSensitiveContent(content, tenantConfig);
  });

  ipcMain.handle('agent-chat', async (event, args) => agentChat(args));
  ipcMain.handle('agent-chat-translate', async (event, args) => agentChatTranslate(args));

  // 数据库操作 IPC
  ipcMain.handle('db-get', async (event, { tableName, conditions }) => {
    await ensureKnownSessionTable(app, tableName);
    return app.sdb.selectOne(tableName, conditions);
  });

  ipcMain.handle('db-put', async (event, { tableName, data }) => {
    await ensureKnownSessionTable(app, tableName);
    // 自动根据主键决定插入或更新 (SQLite 的 INSERT OR REPLACE)
    return app.sdb.replace(tableName, data);
  });

  ipcMain.handle('db-get-all', async (event, { tableName }) => {
    await ensureKnownSessionTable(app, tableName);
    return app.sdb.select(tableName);
  });

  ipcMain.handle('db-bulk-put', async (event, { tableName, dataArray }) => {
    await ensureKnownSessionTable(app, tableName);
    return app.sdb.bulkReplace(tableName, dataArray);
  });

  ipcMain.handle('session-image-to-data-url', (event, args = {}) =>
    platformInstagramCtr.sessionImageToDataUrl(event, args)
  );

  ipcMain.handle('session-media-to-data-url', (event, args = {}) =>
    platformInstagramCtr.sessionMediaToDataUrl(event, args)
  );

    /*
    （1）脚本可以通过直接获取（静态值），不需要通过 IPC 调用，也不用await：
    window.electronAPI?.cardId 会话ID
    window.electronAPI?.platform 平台
    window.electronAPI?.platformUrl 平台URL
    (2)也可以通过IPC调用：get-session-meta，获取会话元数据，需要await：
    const sessionMeta = await window.electronAPI.getSessionMeta();
    console.log('打印sessionMeta', sessionMeta);
    注意两者区别：
    A:WhatsApp、Messenger、Line、X等平台，platformUrl不会变化，是固定的url，直接通过（1）方案获取
    B:Browser平台，platformUrl可能会变化（允许修改），可通过（2）方案获取最新值
   */
  ipcMain.handle('get-session-meta', (event) => {
    const matched = getCardIdBySenderId(app, event.sender.id);
    if (!matched?.view) {
      return { cardId: '', platform: '', platformUrl: '' };
    }
    const { cardId, view } = matched;
    return {
      cardId: String(view.__chat365_cardId || cardId || '').trim(),
      platform: String(view.__chat365_platform || '').trim(),
      platformUrl: String(view.__chat365_platform_url || '').trim(),
    };
  });

  ipcMain.handle('translate-image', async (event, args) => {
    const { imagePath, imageData, from, target } = args;
    let finalPath = imagePath;
    let tempFile = null;

    try {
      if (imageData && imageData.startsWith('data:image')) {
        const base64Data = imageData.replace(/^data:image\/\w+;base64,/, '');
        const buffer = Buffer.from(base64Data, 'base64');
        const tempDir = ensureTempDir(fs, path, path.join(app.getPath('temp'), 'chat365_temp'));
        tempFile = path.join(tempDir, `img_trans_${Date.now()}.png`); 
        fs.writeFileSync(tempFile, buffer);
        finalPath = tempFile;
      }

      if (!finalPath) {
        return { success: false, msg: '未提供图片路径或数据' };
      }

      return await translateImage(finalPath, from, target);
    } catch (error) {
      Log.error('IPC translate-image error:', error);
    }
  });

  ipcMain.handle('save-captured-audio', async (event, args) => {
    const { audioData, format } = args;
     Log.info('🎤 自动捕获音频数据:', audioData);
    try {
      if (!audioData) return { success: false, msg: '没有音频数据' };

      let base64Data = audioData;
      if (audioData.includes('base64,')) {
        base64Data = audioData.split('base64,')[1];
      }

      const buffer = Buffer.from(base64Data, 'base64');
      const tempDir = ensureTempDir(fs, path, path.join(app.getPath('temp'), 'chat365_temp'));
      const fileName = `voice_capture_${Date.now()}.${format || 'pcm'}`;
      const filePath = path.join(tempDir, fileName);
      fs.writeFileSync(filePath, buffer);

      Log.info('🎤 自动捕获音频已保存:', filePath);
      return { success: true, path: filePath };
    } catch (err) {
      Log.error('❌ 保存捕获音频失败:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('translate-voice', async (event, args) => {
    const { voicePath, filePath, audioData, from, target, format } = args;
    let finalPath = voicePath || filePath;

    Log.info('🎤 translate-voice IPC 调用');
    Log.info('  原始参数:', {
      hasVoicePath: !!voicePath,
      hasFilePath: !!filePath,
      hasAudioData: !!audioData,
      audioDataType: typeof audioData,
      audioDataLength: audioData ? audioData.length : 0,
      from,
      target,
      format,
    });

    try {
      if (audioData) {
        Log.info('  处理 audioData...');
        let base64Data = audioData;
        if (audioData.includes('base64,')) {
          base64Data = audioData.split('base64,')[1];
          Log.info('  - 检查到 data-url 格式，已提取 base64 部分');
        } else if (audioData.includes(';base64,')) {
          base64Data = audioData.split(';base64,')[1];
          Log.info('  - 检查到 ;base64 格式，已提取 base64 部分');
        }

        if (base64Data && base64Data.length > 32) {
          const buffer = Buffer.from(base64Data, 'base64');
          const tempDir = ensureTempDir(fs, path, path.join(app.getPath('temp'), 'chat365_temp'));
          finalPath = path.join(tempDir, `voice_trans_${Date.now()}.${format || 'pcm'}`);
          fs.writeFileSync(finalPath, buffer);
          Log.info('  ✅ 语音临时文件已创建:', finalPath, '大小:', buffer.length);
        } else {
          Log.warn('  ⚠️ base64Data 为空或太短:', base64Data ? base64Data.length : 'null');
        }
      }

      if (!finalPath) {
        Log.error('❌ 未能确定语音路径（finalPath 为空）');
        return { success: false, msg: '未提供语音路径或数据' };
      }

      Log.info('📡 调用翻译服务:', { finalPath, from, target, format: format || 'wav' });
      const result = await translateVoice(finalPath, from, target, format || 'wav', args.rate);
      Log.info('📥 服务响应:', result.success ? '成功' : '失败');
      return result;
    } catch (error) {
      Log.error('❌ IPC translate-voice 异常:', error);
      return { success: false, msg: error.message };
    }
  });

  ipcMain.handle('get-script-content', async (event, scriptName) => {
    try {
      const scriptPath = path.join(scriptsDir, scriptName);
      if (fs.existsSync(scriptPath)) {
        return fs.readFileSync(scriptPath, 'utf-8');
      }
      return null;
    } catch (error) {
      Log.error('get-script-content error:', error);
      return null;
    }
  });
  
  // //后期删除
  // ipcMain.handle('online-notify', async (event, args) => {
  //   const { online, platform, avatarUrl, myPhone, unreadCount } = args;
  //   const senderWebContents = event.sender;
  //   const processId = senderWebContents.id;
  //   const mainWin = getMainWindow();

  //   if (!mainWin || !mainWin.webContents) {
  //     return { status: false, message: '未找到主窗口或渲染进程！' };
  //   }
  //   const matched = getCardIdBySenderId(app, processId);
  //   if (!matched) {
  //     Log.warn(`[online-notify] viewsMap 未找到 processId=${processId} 对应的会话`);
  //     return { status: false, message: '未找到对应会话' };
  //   }

  //   const card = await resolveCardBySender(app, processId, platform);

  //   if (card) {
  //     const cardId = matched.cardId;
  //     const status = String(online);
  //     const needsUpdate = (card.online_status !== status)
  //       || (myPhone && card.my_phone !== myPhone)
  //       || (!card.my_phone && myPhone)
  //       || (avatarUrl && card.avatar_url !== avatarUrl)
  //       || (unreadCount !== undefined && card.unread_count !== unreadCount);

  //     if (needsUpdate) {
  //       Log.info(`[online-notify] 更新卡片 ${cardId}: online=${status}, unreadCount=${unreadCount}`);
  //       const updateData = {
  //         online_status: status,
  //         avatar_url: avatarUrl,
  //         my_phone: myPhone || card.my_phone,
  //         window_id: processId,
  //       };
  //       if (unreadCount !== undefined) {
  //         updateData.unread_count = unreadCount;
  //       }

  //       const updateCount = await app.sdb.update('cards', updateData, { platform, card_id: cardId });
  //       Log.info(`[online-notify] 数据库更新完成，受影响行数: ${updateCount}`);

  //       mainWin.webContents.send('online-notify', {
  //         cardId,
  //         platform,
  //         onlineStatus: online,
  //         avatarUrl,
  //         myPhone: myPhone || card.my_phone,
  //         unreadCount,
  //       });
  //       Log.info('登录状态、号码或未读数发生改变已发送给渲染程序');
  //     }
  //   } else {
  //     Log.warn(`[online-notify] 未找到与 processId ${processId} 匹配的卡片记录`);
  //   }

  //   return { status: true, message: '状态修改成功！' };
  // });
  //新代码：按 cardId 关联会话（由 preload additionalArguments 注入）
  ipcMain.handle('notify-online', async (event, args) => {
    const { cardId: cardIdArg, online, platform, avatarUrl, myPhone, unreadCount } = args || {};
    const senderId = event.sender.id;//渲染进程id，尽在当前运行时有效，不保证后续有效！
    const mainWin = getMainWindow();//直接是electron主窗口
    let  cardId = String(cardIdArg || '').trim();
    if (!cardId) {
      const matched = getCardIdBySenderId(app, senderId);
      cardId = String(matched?.cardId || '').trim();
    }
    if (!mainWin || !mainWin.webContents) {
      return { status: false, message: '未找到主窗口或渲染进程！' };
    }
    if (!cardId) {
      Log.warn('[notify-online] 缺少 cardId 参数');
      return { status: false, message: '缺少 cardId' };
    }

    const query = { card_id: cardId };
    if (platform) query.platform = platform;
    let card = await app.sdb.selectOne('cards', query);
    if (!card && platform) {
      card = await app.sdb.selectOne('cards', { card_id: cardId });
    }

    if (card) {
      const status = String(online);
      const needsUpdate = (card.online_status !== status)
        || (myPhone && card.my_phone !== myPhone)
        || (!card.my_phone && myPhone)
        || (avatarUrl && card.avatar_url !== avatarUrl)
        || (!card.avatar_url && avatarUrl)
        || (unreadCount !== undefined && card.unread_count !== unreadCount)
        || String(card.window_id) !== String(senderId);

      if (needsUpdate) {
        Log.info(`[notify-online] 更新卡片 ${cardId}: online=${status}, unreadCount=${unreadCount}`);
        const updateData = {
          online_status: status,
          my_phone: myPhone || card.my_phone,
          window_id: senderId,
        };
        if (avatarUrl) {
          updateData.avatar_url = avatarUrl;
        }
        if (unreadCount !== undefined) {
          updateData.unread_count = unreadCount;
        }

        const updatePlatform = card.platform || platform;
        const updateCount = await app.sdb.update('cards', updateData, { card_id: cardId, platform: updatePlatform });
        Log.info(`[notify-online] 数据库更新完成，受影响行数: ${updateCount}`);

        mainWin.webContents.send('notify-online', {
          cardId,
          platform: updatePlatform,
          onlineStatus: online,
          avatarUrl,
          myPhone: myPhone || card.my_phone,
          unreadCount,
        });
        Log.info('登录状态、号码或未读数发生改变已发送给渲染程序');
      }
    } else {
      Log.warn(`[notify-online] 未找到 cardId=${cardId} 的卡片记录`);
      return { status: false, message: '未找到卡片' };
    }

    return { status: true, message: '状态修改成功！' };
  });

  ipcMain.on('open-ai-drawer', async (event, payload) => {
    console.error('进来open-ai-drawer', event, payload );
    
    try {
      const senderWebContents = event.sender;
      const processId = senderWebContents?.id;
      const data = payload && typeof payload === 'object' ? payload : {};

      const mainWin = getMainWindow();
      if (!mainWin || !mainWin.webContents) {
        Log.warn('[open-ai-drawer] main window not found');
        return;
      }

      let card = await getCardBySenderId(app, processId);
      if (!card?.card_id) {
        Log.warn(`[open-ai-drawer] viewsMap/DB 未找到 processId=${processId} 对应的会话`);
        return;
      }

      const conversationId = String(data.sessionKey || data.chatId || data.conversationId || '');
      const resolvedCardId = String(card.card_id);
      Log.info(`[open-ai-drawer] Resolved cardId: ${resolvedCardId} for processId: ${processId}, conversationId: ${conversationId}`);
      const rawText = data.originalText ?? data.text ?? '';
      const text = typeof rawText === 'string' ? rawText : String(rawText || '');
       if(card.active_status==='false') return   
       Log.info(`广播:`, resolvedCardId, card.active_status)
      mainWin.webContents.send('open-ai-polish-drawer', {
        conversationId,
        cardId: resolvedCardId,
        text,
        originalText: text,
        target: data.target,
      });

      if (resolvedCardId || conversationId) {
        mainWin.webContents.send('chat-id-change', {
          conversationId,
          cardId: resolvedCardId,
          cardStatus: card.active_status,

        });
      }
    } catch (error) {
      Log.error('[open-ai-drawer] forward failed:', error);
    }
  });

  ipcMain.on('chat-id-change', async (event, payload) => {
    try {
      const senderWebContents = event.sender;
      const processId = senderWebContents?.id;
      const data = payload && typeof payload === 'object' ? payload : {};

      const mainWin = getMainWindow();
      if (!mainWin || !mainWin.webContents) {
        return;
      }

      const card = await getCardBySenderId(app, processId);
      if (!card?.card_id) {
        Log.warn(`[chat-id-change] viewsMap/DB 未找到 processId=${processId} 对应的会话`);
        return;
      }

      const resolvedCardId = String(card.card_id);
      const conversationId = String(data.sessionKey || data.chatId || data.conversationId || '');

      mainWin.webContents.send('chat-id-change', {
        chatId: conversationId,
        conversationId,
        cardId: resolvedCardId,
        cardStatus: card.active_status,
      });
    } catch (error) {
      Log.error('[chat-id-change] forward failed:', error);
    }
  });

  ipcMain.on('facebook-main-push', async (event, payload) => {
    try {
      const senderWebContents = event.sender;
      const processId = senderWebContents?.id;
      const data = payload && typeof payload === 'object' ? payload : {};

      const mainWin = getMainWindow();
      if (!mainWin || !mainWin.webContents) {
        return;
      }

      const card = await getCardBySenderId(app, processId);
      if (!card?.card_id) {
        Log.warn(`[facebook-main-push] viewsMap/DB not found. processId=${processId}`);
        return;
      }

      mainWin.webContents.send('facebook-main-push', {
        ...data,
        cardId: String(card.card_id),
        cardStatus: card.active_status,
      });
    } catch (error) {
      Log.error('[facebook-main-push] forward failed:', error);
    }
  });

  // 通用人设话术事件转发。各平台注入脚本统一发送该频道，
  // 主窗口根据 payload.platform 交给对应平台页面处理。
  ipcMain.on('script-guide-main-push', async (event, payload) => {
    try {
      const processId = event.sender?.id;
      const data = payload && typeof payload === 'object' ? payload : {};
      const mainWin = getMainWindow();
      if (!mainWin?.webContents) return;

      const card = await getCardBySenderId(app, processId);
      if (!card?.card_id) {
        Log.warn(`[script-guide-main-push] viewsMap/DB not found. processId=${processId}`);
        return;
      }

      mainWin.webContents.send('script-guide-main-push', {
        ...data,
        platform: String(data.platform || card.platform || ''),
        cardId: String(card.card_id),
        cardStatus: card.active_status,
      });
    } catch (error) {
      Log.error('[script-guide-main-push] forward failed:', error);
    }
  });
  //@electron/bootstrap/register-window-ready-ipc.js 的  ipcMain.on('session-geo-update', handleSessionGeoUpdate);  和@frontend/src/views/platform/AsideCard.vue 的  ipc.on('session-geo-update', handleSessionGeoUpdate); 是不是重复了？
  //不是重复，是一前一后的转发链路，都需要。是主进程接收端：接收 WebView/注入脚本发上来的 geo 数据（ipc.send），再定位到对应 cardId，然后 mainWin.webContents.send('session-geo-update', ...) 发给前端页面。
  const handleSessionGeoUpdate = async (event, payload) => {
    try {
      const senderWebContents = event.sender;
      const processId = senderWebContents?.id;
      const mainWin = getMainWindow();
      if (!mainWin || !mainWin.webContents) {
        return;
      }

      const platform = String(payload?.platform || 'Telegram');
      const card = await getCardBySenderId(app, processId);
      if (!card?.card_id) {
        Log.warn(`[session-geo-update] viewsMap/DB 未找到 processId=${processId} platform=${platform}`);
        return;
      }

      mainWin.webContents.send('session-geo-update', {
        cardId: String(card.card_id),
        platform,
        ip: payload?.ip || '',
        country: payload?.country || '',
        city: payload?.city || '',
      });
    } catch (error) {
      Log.error('[session-geo-update] forward failed:', error);
    }
  };

  ipcMain.on('session-geo-update', handleSessionGeoUpdate); 

  function resolvePlatformScriptNameByUrl(url, platforms = []) {
    const sortedPlatforms = [...platforms].sort((a, b) => b.url.length - a.url.length);
    const byPrefix = sortedPlatforms.find((item) => url === item.url || url.startsWith(item.url))?.platform;
    if (byPrefix) {
      return byPrefix;
    }
    try {
      const host = new URL(String(url || '')).hostname.toLowerCase();
      if (host === 'messenger.com' || host.endsWith('.messenger.com')) {
        return 'Messenger';
      }
      if (host === 'www.facebook.com' || host === 'facebook.com' || host.endsWith('.facebook.com')) {
        return 'FaceBook';
      }
      if (host === 'www.instagram.com' || host === 'instagram.com' || host.endsWith('.instagram.com')) {
        return 'Instagram';
      }
      if (host === 'x.com' || host.endsWith('.x.com') || host === 'twitter.com' || host.endsWith('.twitter.com')) {
        return 'X';
      }
      if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
        return 'TikTok';
      }
      if (host === 'ophjlpahpchlmihnnnihgmmeilfjmjjc') {
        return 'Line';
      }
    } catch (_) {}
    return '';
  }

  ipcMain.on('execute-js-operation', async (event, url) => {
    const platforms = app.platforms ?? [];
    try {
      const senderWebContents = event.sender;
      const senderCard = await getCardBySenderId(app, senderWebContents?.id).catch(() => null);
      const senderPlatform = String(senderCard?.platform || '').trim();
      //const fileName = senderPlatform === 'Browser' ? 'Browser' : resolvePlatformScriptNameByUrl(url, platforms);
      const fileName = senderPlatform;//直接是平台名字？resolvePlatformScriptNameByUrl可以删除？
      // Log.info(`[execute-js-operation] 收到注入请求: url=${url}, identified platform=${fileName}`);

      if (String(url || '').startsWith('chrome-error://')  ) {
        Log.info('\r\n\r\nchrome-error/data=>>>>>>>>>>[execute-js-operation] 错误页，忽略注入请求：', url);
        return;
      }else if (  String(url || '').startsWith('data:text/html')  ) {//data:text/html 是因为我们现在的自定义网络错误页就是通过 data: URL 加载进去的。但这个页面不是 WhatsApp / Facebook / Browser 等平台页面，不需要注入业务脚本。如果不拦截，就会打印
        Log.info('\r\n\r\nchrome-error/data=>>>>>>>>>>[execute-js-operation] 错误页，忽略注入请求=》data:text/html自定义网络错误页');
        return;
      }
      if (!fileName) {
        Log.warn('[execute-js-operation] 没有找到该地址对应的js代码：', url);
        return;
      }
      // X：未登录前不注入 common_ui / 业务脚本，降低风控误判（仅 X）
      if (/^x$/i.test(fileName)) {
        const { isXLoggedIn } = require('../utils/xSessionHardening');
        const loggedIn = await isXLoggedIn(senderWebContents);
        if (!loggedIn) {
          Log.info('[execute-js-operation][X] 未登录，跳过脚本注入:', url);
          return;
        }
      }
      // 通用脚本平台，注入 common_ui.js(优先级比较高)
      const use_common_script_platforms = new Set(['FaceBook', 'Telegram', 'Browser', 'X', 'WhatsApp']);
      if ( true ) {//if (use_common_script_platforms.has(fileName)) {
        const common_path = path.join(scriptsDir, 'common_ui.js');
        if (fs.existsSync(common_path)) {
          await senderWebContents.executeJavaScript(fs.readFileSync(common_path, 'utf-8'));
        }
        const common_path2 = path.join(scriptsDir, 'common_ui_translate.js');
        if (fs.existsSync(common_path2)) {
          await senderWebContents.executeJavaScript(fs.readFileSync(common_path2, 'utf-8'));
        }
      }

      let targetDirOrFileName = fileName;
       Log.info('fileName' , fileName);
      
      // if (fileName === 'WhatsApp') {
      //   targetDirOrFileName = 'whatsAppV1';
      // }
      const bundlePath = path.join(scriptsDir, `${targetDirOrFileName}`);
      let pathsToInject;
      try { 
         Log.info(' bundlePath+fileName' , bundlePath, fileName);
        if (fs.existsSync(bundlePath) && fs.statSync(bundlePath).isDirectory()) {
          const names = fs
            .readdirSync(bundlePath)
            .filter((n) => String(n).toLowerCase().endsWith('.js'))
            .sort();
          pathsToInject =
            names.length > 0
              ? names.map((n) => path.join(bundlePath, n))
              : [path.join(scriptsDir, `${fileName}.js`)];
               Log.info('文件夹目录 bundlePath+fileName' , bundlePath, fileName);
        } else {
           Log.info('文件bundlePath+fileName' , bundlePath, fileName);
          pathsToInject = [path.join(scriptsDir, `${fileName}.js`)];
        }
      } catch (_) {
        pathsToInject = [path.join(scriptsDir, `${fileName}.js`)];
      }

      for (const scriptPath of pathsToInject) {
        const rel = path.relative(scriptsDir, scriptPath);
        try {
          if (!fs.existsSync(scriptPath)) {
            Log.error(`❌ [Chat365] [Injection] 脚本文件不存在: ${scriptPath}`);
            continue;
          }
          const content = fs.readFileSync(scriptPath, 'utf-8');
          Log.info(`📄 [Chat365] [Injection] 读取脚本成功: ${rel}, 长度: ${content.length}`);
          
          await senderWebContents.executeJavaScript(content);
          Log.info(`✅ [Chat365] [Injection] 注入执行成功: ${rel}`);
        } catch (err) {
          Log.error(`❌ [Chat365] [Injection] 注入失败: ${rel}, Error: ${err.message}`);
        }
      }
      Log.info('脚本已成功在渲染进程中执行');
    } catch (error) {
      Log.error('执行脚本时出错:', error);
    }
  });

  ipcMain.on('message-notify', async () => {});

  ipcMain.on('filter-notify', (event, data) => {
    Log.info('接收到的网页数据:', data);
    const { cardId, phoneNumber, platform, result: { phone_status, message } } = data;
    app.sdb.insert('number_record', {
      card_id: cardId,
      phone_number: phoneNumber,
      platform,
      phone_status,
      message,
      status: 'true',
    });
    const mainWin = getMainWindow();
    if (mainWin && mainWin.webContents) {
      mainWin.webContents.send('number_filter-notify', data);
      Log.info('号码过滤消息推送成功：');
    }
  });

  ipcMain.handle('new-message-notify', async (event, data) => {
    const { platform, unreadCount } = data;
    const senderWebContents = event.sender;
    const processId = senderWebContents.id;

    const card = await getCardBySenderId(app, processId);
    if (!card) {
      Log.warn(`[new-message-notify] viewsMap/DB 未找到 processId=${processId} platform=${platform}`);
      return;
    }

    Log.info('收到新消息:', platform, processId, '未读数:', unreadCount);
    Log.info('获取到对应卡片数据：', card);

    const updateData = { unread_count: unreadCount || 0 };
    if (card.active_status === 'false') {
      updateData.show_badge = 'true';
    }

    await app.sdb.update('cards', updateData, { card_id: card.card_id });

    const mainWin = getMainWindow();
    if (mainWin && mainWin.webContents) {
      mainWin.webContents.send('new-message-notify', { cardId: card.card_id, platform: card.platform });
      Log.info('新消息提醒推送成功：');
    }
  });

  ipcMain.handle('show-user-portrait-panel', async (event, data) => {
    const { platform, phone_number } = data;
    if (phone_number === '' || phone_number === undefined) return;

    const senderWebContents = event.sender;
    const processId = senderWebContents.id;
    const card = await getCardBySenderId(app, processId);
    if (!card) return;

    const mainWin = getMainWindow();
    if (mainWin && mainWin.webContents) {
      const args = { card_id: card.card_id, platform: card.platform, phone_number };
      const result = await getUserService().getUserPortrait(args);
      mainWin.webContents.send('open-user-portrait', result);
    }
  });

  ipcMain.handle('fetch-tenant-setting', async (event, args = {}) => {
    try {
      Log.info('📡 IPC: fetch-tenant-setting 被调用');
      if (args && args.token) {
        app.boxToken = args.token;
      }
      const response = await getTenantSetting();
      if (response && response.code === 401) {
        Log.info('fetch-tenant-setting: 未登录或 token 失效，不拉取租户配置');
        return { success: false, needLogin: true, msg: response.msg || '请先登录' };
      }
      if (response && response.code === 200) {
        const config = response.data;
        const configStorage = getConfigJsonStorage();
        configStorage.setItem('tenantConfig', config);
        app.tenantConfig = config;
        Log.info('✅ 租户配置已从后端获取并持久化');
        return { success: true, data: config };
      }
      Log.warn('获取租户配置失败:', response?.msg);
      return { success: false, msg: response?.msg || '获取配置失败' };
    } catch (err) {
      Log.warn('fetch-tenant-setting 异常:', err.message || err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('sync-new-fan', async (event, args) => syncNewFan(args));

  ipcMain.handle('sync-whatsapp-contacts', async (event, args) => {
    const { platform, myPhone, contacts, totalCount, isBatchAdd } = args;
    Log.info(`🚀 [Contacts] 正在调用批量同步粉丝接口参数: ${JSON.stringify(args)}`);
    if (isBatchAdd) {
    Log.info(`🚀 [Contacts] 正在调用批量同步粉丝接口: ${myPhone}`);
      return batchAddFans(args);
    }

    Log.info(`📇 [Contacts] 收到 ${totalCount} 条 WhatsApp 联系人, myPhone: ${myPhone}`);

    try {
      const mainWin = getMainWindow();
      if (mainWin && mainWin.webContents) {
        mainWin.webContents.send('whatsapp-contacts-update', {
          platform,
          myPhone,
          contacts,
          totalCount,
        });
        Log.info('📇 [Contacts] 联系人数据已转发给前端渲染进程');
      }
      return { status: true, message: '联系人同步成功' };
    } catch (error) {
      Log.error('📇 [Contacts] 处理联系人数据出错:', error);
      return { status: false, message: error.message };
    }
  });

  ipcMain.handle('get-heavy-fans', async (event, args) => {
    try {
      Log.info('📡 IPC: get-heavy-fans 被调用', args);
      return await getHeavyFans(args);
    } catch (err) {
      Log.error('❌ get-heavy-fans 异常:', err);
      return { success: false, error: err.message };
    }
  });

  
  /*由注入脚本发起（IPC invoke），主进程按当前会话代理配置获取地理信息，规避页面 CSP 限制
（一）请注意：
（1） 不再用主进程普通请求，也不再靠读代理配置去模拟！！！！
（2）event.sender.session.fetch(...)这意味着：请求发起上下文绑定当前会话 webContents 的 session。会继承该会话代理/分区网络栈
（3）不受 Facebook 页面 CSP 的 connect-src 限制（因为不是页面 JS 的 window.fetch）.
（二）调用链
FaceBook.js（注入脚本）→ ipc.invoke('session-geo-fetch-current')→ 主进程用 sender.session.fetch 拉取 Geo→ 返回给注入脚本继续显示和上报
（三）event 是 Electron IPC 自动传入的，不是手动传的。event 主要用来拿“是谁发起的”：
const senderWebContents = event.sender
const sessionRef = senderWebContents?.session
这就是为什么 session-geo-fetch-current 可以用到当前会话对应的 session.fetch：它是从 event.sender 反查到发起 invoke 的那个 webContents。
  */
ipcMain.handle('session-geo-fetch-current', async (event) => {
  try {
    const senderWebContents = event.sender;
    const sessionRef = senderWebContents?.session;
    if (!sessionRef || typeof sessionRef.fetch !== 'function') {
      return { status: false, message: '当前会话不支持 session.fetch' };
    }

    const providers = getSessionGeoProviderDefs();

    let lastError = null;
    for (const p of providers) {
      try {
        const response = await sessionRef.fetch(p.url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) {
          throw new Error(`http ${response.status}`);
        }
        const json = await response.json();
        const parsed = p.parse(json);
        const row = {
          ip: parsed?.ip || '',
          country: parsed?.country || '',
          city: parsed?.city || '',
          latitude: parsed?.latitude ?? '',
          longitude: parsed?.longitude ?? '',
          timezone: parsed?.timezone || '',
          url: p.url,
          languages: '',
        };
        if (!row.ip) {
          throw new Error('无有效IP');
        }
        return { status: true, data: row };
      } catch (e) {
        lastError = e;
      }
    }
    return { status: false, message: lastError?.message || '会话定位获取失败' };
  } catch (error) {
    Log.error('[session-geo-fetch-current] failed:', error);
    return { status: false, message: error?.message || String(error) };
  }
});

    /**
   * 测试使用，可删除！
   */
    ipcMain.handle('bare-ipc.echo', async (event, payload) => {
      return {
        ok: true,
        channel: 'bare-ipc.echo',
        time: new Date().toISOString(),
        echo: payload ?? null,
      };
    });
      /**
   * 测试使用，可删除！
   */
    ipcMain.on('bare-ipc.ping', (event, payload) => {
      const mainWin = getMainWindow();
      if (!mainWin || !mainWin.webContents) return;
      mainWin.webContents.send('bare-ipc.pong', {
        channel: 'bare-ipc.pong',
        time: new Date().toISOString(),
        ping: payload ?? null,
      });
    });


}

module.exports = {
  registerWindowReadyIpc,
};
