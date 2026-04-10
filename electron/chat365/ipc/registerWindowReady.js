'use strict';

const { logger } = require('ee-core/log');
const { getMainWindow } = require('ee-core/electron');
const { app } = require('electron');
const pathMod = require('path');
const fsMod = require('fs');
const {
  translateText,
  getLanguages,
  checkSensitiveContent,
  translateImage,
  translateVoice,
  getTenantSetting,
  syncNewFan,
  batchAddFans,
  getHeavyFans,
  agentChat,
  getDictData,
} = require('../../api/index');
const Storage = require('../../utils/jsonFileStorage');
const { userService } = require('../../service/user');
const { registerIpcHandle, registerIpcListener } = require('./ipcUtils');

const SCRIPTS_DIR = pathMod.join(__dirname, '..', '..', 'scripts');

/** window-ready 阶段注册的自定义 IPC */
function registerWindowReadyIpc() {
    registerIpcHandle('language-list', async (event) => {
      return getLanguages()
    });
    registerIpcHandle('translate-text', async (event, args) => {
      const {text,local,target} = args
      return translateText(text,local,target)
    });
    registerIpcHandle('check-sensitive-content', async (event, args) => {
      const { content,tenantConfig } = args;
      return checkSensitiveContent(content, tenantConfig);
    });
    registerIpcHandle('agent-chat', async (event, args) => {
      return agentChat(args)
    });
    registerIpcHandle('get-dict-data', async (event, dictType) => {
      return getDictData(dictType)
    });

    registerIpcHandle('translate-image', async (event, args) => {
      const { imagePath, imageData, from, target } = args;
      let finalPath = imagePath;
      let tempFile = null;

      try {
        if (imageData && imageData.startsWith('data:image')) {
          // base64 数据，保存到临时文件
          const base64Data = imageData.replace(/^data:image\/\w+;base64,/, "");
          const buffer = Buffer.from(base64Data, 'base64');
          const tempDir = pathMod.join(app.getPath('temp'), 'chat365_temp');
          if (!fsMod.existsSync(tempDir)) fsMod.mkdirSync(tempDir);
          tempFile = pathMod.join(tempDir, `img_trans_${Date.now()}.png`);
          fsMod.writeFileSync(tempFile, buffer);
          finalPath = tempFile;
        }

        if (!finalPath) {
          return { success: false, msg: '未提供图片路径或数据' };
        }

        const result = await translateImage(finalPath, from, target);
        
        // [DEBUG] 临时文件不再删除，保留在 chat365_temp 中方便调试
        /*
        if (tempFile && fsMod.existsSync(tempFile)) {
          try { fsMod.unlinkSync(tempFile); } catch(e) {}
        }
        */

        return result;
      } catch (error) {
        logger.error('IPC translate-image error:', error);
        /*
        if (tempFile && fsMod.existsSync(tempFile)) {
          try { fsMod.unlinkSync(tempFile); } catch(e) {}
        }
        */
      }
    });

    registerIpcHandle('save-captured-audio', async (event, args) => {
      const { audioData, format } = args;
      try {
        if (!audioData) return { success: false, msg: '没有音频数据' };

        let base64Data = audioData;
        if (audioData.includes('base64,')) {
            base64Data = audioData.split('base64,')[1];
        }

        const buffer = Buffer.from(base64Data, 'base64');
        const tempDir = pathMod.join(app.getPath('temp'), 'chat365_temp');
        if (!fsMod.existsSync(tempDir)) fsMod.mkdirSync(tempDir, { recursive: true });
        
        const fileName = `voice_capture_${Date.now()}.${format || 'pcm'}`;
        const filePath = pathMod.join(tempDir, fileName);
        fsMod.writeFileSync(filePath, buffer);
        
        logger.info('🎤 自动捕获音频已保存:', filePath);
        return { success: true, path: filePath };
      } catch (err) {
        logger.error('❌ 保存捕获音频失败:', err);
        return { success: false, error: err.message };
      }
    });

    registerIpcHandle('translate-voice', async (event, args) => {
      const { voicePath, filePath, audioData, from, target, format } = args;
      let finalPath = voicePath || filePath;
      let tempFile = null;
      
      logger.info('🎤 translate-voice IPC 调用');
      logger.info('  原始参数:', { 
        hasVoicePath: !!voicePath, 
        hasFilePath: !!filePath,
        hasAudioData: !!audioData,
        audioDataType: typeof audioData,
        audioDataLength: audioData ? audioData.length : 0,
        from, 
        target, 
        format 
      });
      
      try {
        if (audioData) {
          logger.info('  处理 audioData...');
          // 处理 base64 数据
          let base64Data = audioData;
          if (audioData.includes('base64,')) {
            base64Data = audioData.split('base64,')[1];
            logger.info('  - 检查到 data-url 格式，已提取 base64 部分');
          } else if (audioData.includes(';base64,')) {
            base64Data = audioData.split(';base64,')[1];
            logger.info('  - 检查到 ;base64 格式，已提取 base64 部分');
          }
          
          if (base64Data && base64Data.length > 32) {
            const buffer = Buffer.from(base64Data, 'base64');
            const tempDir = pathMod.join(app.getPath('temp'), 'chat365_temp');
            if (!fsMod.existsSync(tempDir)) fsMod.mkdirSync(tempDir, { recursive: true });
            
            tempFile = pathMod.join(tempDir, `voice_trans_${Date.now()}.${format || 'pcm'}`);
            fsMod.writeFileSync(tempFile, buffer);
            finalPath = tempFile;
            
            logger.info('  ✅ 语音临时文件已创建:', tempFile, '大小:', buffer.length);
          } else {
            logger.warn('  ⚠️ base64Data 为空或太短:', base64Data ? base64Data.length : 'null');
          }
        }

        if (!finalPath) {
          logger.error('❌ 未能确定语音路径（finalPath 为空）');
          return { success: false, msg: '未提供语音路径或数据' };
        }

        logger.info('📡 调用翻译服务:', { finalPath, from, target, format: format || 'wav' });
        const result = await translateVoice(finalPath, from, target, format || 'wav', args.rate);
        
        logger.info('📥 服务响应:', result.success ? '成功' : '失败');
        
        return result;
      } catch (error) {
        logger.error('❌ IPC translate-voice 异常:', error);
        return { success: false, msg: error.message };
      }
    });

    registerIpcHandle('get-script-content', async (event, scriptName) => {
      try {
        const scriptPath = pathMod.join(SCRIPTS_DIR, scriptName);
        if (fsMod.existsSync(scriptPath)) {
          return fsMod.readFileSync(scriptPath, 'utf-8');
        }
        return null;
      } catch (error) {
        logger.error('get-script-content error:', error);
        return null;
      }
    });

    registerIpcHandle('online-notify', async (event, args) => {
      const {online,platform,avatarUrl,myPhone, unreadCount} = args;
      // 获取发送消息的渲染进程的 webContents 对象
      const senderWebContents = event.sender;
      const processId = senderWebContents.id;
      const mainWin = getMainWindow();
      if (mainWin && mainWin.webContents) {
        let card = await app.sdb.selectOne('cards', { window_id: processId });
        
        // 如果没找到，尝试通过 active_status 兜底（处理初始化或刷新时 ID 未同步的情况）
        if (!card) {
          card = await app.sdb.selectOne('cards', { active_status: 'true', platform: platform });
          if (card) {
            logger.info(`[online-notify] 通过 active_status 找到匹配卡片: ${card.card_id}, 正同步 window_id 为 ${processId}`);
          }
        }

        if (card) {
          const cardId = card.card_id;
          const status = String(online);
          const needsUpdate = (card.online_status !== status) || 
                              (myPhone && card.my_phone !== myPhone) ||
                              (!card.my_phone && myPhone) ||
                              (unreadCount !== undefined && card.unread_count !== unreadCount);
          
          if (needsUpdate) {
            logger.info(`[online-notify] 更新卡片 ${cardId}: online=${status}, unreadCount=${unreadCount}`);
            const updateData = { 
              online_status: status, 
              avatar_url: avatarUrl, 
              my_phone: myPhone || card.my_phone, 
              window_id: processId 
            };
            if (unreadCount !== undefined) {
              updateData.unread_count = unreadCount;
            }

            const updateCount = await app.sdb.update('cards', 
              updateData, 
              { platform: platform, card_id: cardId }
            );
            logger.info(`[online-notify] 数据库更新完成，受影响行数: ${updateCount}`);
            
            mainWin.webContents.send('online-notify', { 
              cardId: cardId, 
              platform: platform,
              onlineStatus: online, 
              avatarUrl: avatarUrl, 
              myPhone: myPhone || card.my_phone,
              unreadCount: unreadCount
            });
            logger.info(`登录状态、号码或未读数发生改变已发送给渲染程序`);
          }
        } else {
          logger.warn(`[online-notify] 未找到与 processId ${processId} 匹配的卡片记录`);
        }
        return { status: true, message: '状态修改成功！' };
      } else {
        return { status: false, message: '未找到主窗口或渲染进程！' };
      }
    });
    // 接收渲染进程发送的 IPC 消息，并执行 JS 操作
    // Forward AI drawer open events from webview scripts to the main renderer.
    registerIpcListener('open-ai-drawer', async (event, payload) => {
      try {
        const senderWebContents = event.sender;
        const processId = senderWebContents?.id;
        const data = payload && typeof payload === 'object' ? payload : {};

        const mainWin = getMainWindow();
        if (!mainWin || !mainWin.webContents) {
          logger.warn('[open-ai-drawer] main window not found');
          return;
        }

        let card = processId ? await app.sdb.selectOne('cards', { window_id: processId }) : null;
        if (!card) {
          card = await app.sdb.selectOne('cards', { active_status: 'true', platform: 'WhatsApp' });
          logger.info('[open-ai-drawer] Find card via active_status fallback');
        }
        const conversationId = String(data.chatId || data.conversationId || '');
        const resolvedCardId = String(card?.card_id || '');
        logger.info(`[open-ai-drawer] Resolved cardId: ${resolvedCardId} for processId: ${processId}, conversationId: ${conversationId}`);
        const rawText = data.originalText ?? data.text ?? '';
        const text = typeof rawText === 'string' ? rawText : String(rawText || '');

        mainWin.webContents.send('open-ai-polish-drawer', {
          conversationId,
          cardId: resolvedCardId,
          text,
          originalText: text,
        });

        if (resolvedCardId || conversationId) {
          mainWin.webContents.send('chat-id-change', {
            conversationId,
            cardId: resolvedCardId,
          });
        }
      } catch (error) {
        logger.error('[open-ai-drawer] forward failed:', error);
      }
    });

    // Forward contact switch events from WhatsApp webview to renderer.
    registerIpcListener('chat-id-change', async (event, payload) => {
      try {
        const senderWebContents = event.sender;
        const processId = senderWebContents?.id;
        const data = payload && typeof payload === 'object' ? payload : {};

        const mainWin = getMainWindow();
        if (!mainWin || !mainWin.webContents) {
          return;
        }

        let card = processId ? await app.sdb.selectOne('cards', { window_id: processId }) : null;
        if (!card) {
          card = await app.sdb.selectOne('cards', { active_status: 'true', platform: 'WhatsApp' });
        }

        const resolvedCardId = String(card?.card_id || '');
        const conversationId = String(data.chatId || data.conversationId || '');

        mainWin.webContents.send('chat-id-change', {
          chatId: conversationId,
          conversationId,
          cardId: resolvedCardId,
        });
      } catch (error) {
        logger.error('[chat-id-change] forward failed:', error);
      }
    });

    registerIpcListener('execute-js-operation', async (event,url) => {
      const platforms = app.platforms ?? []
      try {
        // 获取发送该消息的渲染进程的 webContents
        const senderWebContents = event.sender;
        // 先精确匹配，再前缀匹配（兼容子路径 / 哈希路由），按 URL 长度从长到短优先
        const sortedPlatforms = [...platforms].sort((a, b) => b.url.length - a.url.length);
        const fileName = sortedPlatforms.find(item => url === item.url || url.startsWith(item.url))?.platform;
        logger.info(`[execute-js-operation] url: ${url}, identified platform: ${fileName}, total platforms: ${platforms.length}`);
        
        if (fileName) {
          // 获取要执行的 JavaScript 文件内容
          const scriptPath = pathMod.join(SCRIPTS_DIR, `${fileName}.js`);
          const scriptContent = fsMod.readFileSync(scriptPath, 'utf-8');
          
          // 如果是 WhatsApp，额外注入 html2canvas
          if (fileName === 'WhatsApp') {
            const h2cPath = pathMod.join(SCRIPTS_DIR, 'html2canvas.min.js');
            if (fsMod.existsSync(h2cPath)) {
              logger.info('同步注入 html2canvas.min.js');
              const h2cContent = fsMod.readFileSync(h2cPath, 'utf-8');
              await senderWebContents.executeJavaScript(h2cContent);
            }
          }

          // 在发送该消息的渲染进程中执行 JavaScript
          logger.info(`🚀 [Chat365] 正向 ${url} 注入脚本: ${fileName}.js`);
          await senderWebContents.executeJavaScript(scriptContent);
          logger.info('脚本已成功在渲染进程中执行');
        }else {
          logger.error('没有找到该地址对应的js代码：',url)
        }
      } catch (error) {
        logger.error('执行脚本时出错:', error);
      }
    });
    registerIpcListener('message-notify', async (event,args) => {
      // 获取发送消息的渲染进程的 webContents 对象
      const senderWebContents = event.sender;
      const processId = senderWebContents.id;
    });
    // 监听来自渲染进程的 `号码过滤` 事件
    registerIpcListener('filter-notify', (event, data) => {
      // 处理接收到的数据
      logger.info("接收到的网页数据:", data);
      const {cardId,phoneNumber,platform,result:{ phone_status, message }} = data;
      // 写入数据库
      app.sdb.insert('number_record',{card_id:cardId,phone_number:phoneNumber,platform:platform,phone_status:phone_status,message:message,status:'true'});
      const mainWin = getMainWindow();
      if (mainWin && mainWin.webContents) {
        mainWin.webContents.send('number_filter-notify',data)
        logger.info('号码过滤消息推送成功：')
      }
    });
    registerIpcHandle('new-message-notify', async (event, data) => {
      const {platform, unreadCount} = data;
      // 获取发送消息的渲染进程的 webContents 对象
      const senderWebContents = event.sender;
      const processId = senderWebContents.id;
      // 优先匹配当前活跃的卡片，防止数据库中 stale 的 window_id 导致匹配到错误的旧记录
      let card = await app.sdb.selectOne('cards', { window_id: processId, platform: platform, active_status: 'true' });
      if (!card) {
          card = await app.sdb.selectOne('cards', { window_id: processId, platform: platform });
          logger.info('从非活跃卡片中找到匹配：', card?.card_id);
      }

      // 处理接收到的数据
      logger.info("收到新消息:", platform, processId, "未读数:", unreadCount);
      if (!card) return;
      logger.info('获取到对应卡片数据：', card)

      // 修改数据库字段并发送通知给主进程
      const updateData = { unread_count: unreadCount || 0 };
      // 仅在非活跃状态下标记 show_badge 为 true，保持 UI 逻辑一致（活跃卡片不显红点）
      if (card.active_status === 'false') {
          updateData.show_badge = 'true';
      }
      
      // 更新该卡片的未读数（即便是活跃卡片也更新数据库，以便切换时保留数字）
      await app.sdb.update('cards', updateData, { card_id: card.card_id });
      
      const mainWin = getMainWindow();
      if (mainWin && mainWin.webContents) {
        mainWin.webContents.send('new-message-notify', {cardId:card.card_id,platform:card.platform})
        logger.info('新消息提醒推送成功：')
      }
    });
    //用户画像按钮监听
    registerIpcHandle('show-user-portrait-panel', async (event, data) => {
      const {platform, phone_number} = data;
      if (phone_number==='' || phone_number===undefined) return;
      // 获取发送消息的渲染进程的 webContents 对象
      const senderWebContents = event.sender;
      const processId = senderWebContents.id;
      const card = app.sdb.selectOne('cards', {window_id: processId, platform: platform})
      if (!card) return;
      const mainWin = getMainWindow();
      if (mainWin && mainWin.webContents) {
        //构建数据
        const args = {card_id: card.card_id, platform: card.platform,phone_number:phone_number};
        const result = await userService.getUserPortrait(args)
        mainWin.webContents.send('open-user-portrait', result)
      }
    });

    // 从后端刷新并解析租户配置
    registerIpcHandle('fetch-tenant-setting', async (event) => {
      try {
        logger.info('📡 IPC: fetch-tenant-setting 被调用');
        const response = await getTenantSetting();
        if (response && response.code === 200) {
          const config = response.data;
          // 持久化到本地
          const configStorage = Storage.connection('config.json');
          configStorage.setItem('tenantConfig', config);
          app.tenantConfig = config;
          logger.info('✅ 租户配置已从后端获取并持久化');
          return { success: true, data: config };
        }
        logger.error('❌ 获取租户配置失败:', response?.msg);
        return { success: false, msg: response?.msg || '获取配置失败' };
      } catch (err) {
        logger.error('❌ fetch-tenant-setting 异常:', err);
        return { success: false, error: err.message };
      }
    });

    registerIpcHandle('sync-new-fan', async (event, args) => {
      return await syncNewFan(args);
    });

    // 接收 WhatsApp IndexedDB 联系人数据并转发给前端或直接同步后端
    registerIpcHandle('sync-whatsapp-contacts', async (event, args) => {
      const { platform, myPhone, contacts, totalCount, isBatchAdd } = args;
      
      // 如果明确是批量增加粉丝请求，则调用后端接口同步
      if (isBatchAdd) {
        logger.info(`🚀 [Contacts] 正在调用批量同步粉丝接口: ${myPhone}`);
        return await batchAddFans(args);
      }

      logger.info(`📇 [Contacts] 收到 ${totalCount} 条 WhatsApp 联系人, myPhone: ${myPhone}`);
      
      try {
        const mainWin = getMainWindow();
        if (mainWin && mainWin.webContents) {
          mainWin.webContents.send('whatsapp-contacts-update', {
            platform,
            myPhone,
            contacts,
            totalCount
          });
          logger.info('📇 [Contacts] 联系人数据已转发给前端渲染进程');
        }
        return { status: true, message: '联系人同步成功' };
      } catch (error) {
        logger.error('📇 [Contacts] 处理联系人数据出错:', error);
        return { status: false, message: error.message };
      }
    });

    registerIpcHandle('get-heavy-fans', async (event, args) => {
      try {
        logger.info('📡 IPC: get-heavy-fans 被调用', args);
        const response = await getHeavyFans(args);
        return response;
      } catch (err) {
        logger.error('❌ get-heavy-fans 异常:', err);
        return { success: false, error: err.message };
      }
    });
}

module.exports = { registerWindowReadyIpc };
