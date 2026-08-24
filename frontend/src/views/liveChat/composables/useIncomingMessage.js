import { nextTick } from 'vue';
import { ElMessageBox } from 'element-plus';
import { getIncomingMessageKey, getMessageAction } from '../utils/messageHelpers';
import { TYPING_CLEAR_REASONS } from '../utils/typingPreviewHelpers';

export function useIncomingMessage({
  activeGroupId,
  activePluginId,
  activeSession,
  adjustPluginUnreadCount,
  appendMessageReader,
  applyRenderedMessageLimit,
  clearReadSessionTimer,
  clearSendPendingState,
  clearTypingPreview,
  confirmCachedMessageFromServerMessage,
  confirmLocalMessageFromServerMessage,
  decorateIncomingMessage,
  decryptMessageForRender,
  failedPluginMessage,
  findGroupChatItem,
  getMessageGroupKey,
  getMessagePluginId,
  groupSessionKeyBySessionId,
  handleActiveGroupMessageRead,
  handleInputtingMessage,
  handleRefresh,
  hasRenderableMessageText,
  hasRenderedMessage,
  idbUpsertMessage,
  isCurrentPluginMessage,
  isGroupChatActive,
  isPluginUnavailablePayload,
  isSelf,
  loadGroupChatList,
  loadSessions,
  markMessageRead,
  messageText,
  messages,
  moveSessionToFrontWithPatch,
  patchGroupByNewMessage,
  pendingSentContextIds,
  processingIncomingMessageKeys,
  removePendingSentContext,
  removePluginUnavailableSentMessages,
  resolveSenderNames,
  resolveSessionListParams,
  scheduleReadSession,
  senderNameMap,
  sessions,
  syncSessionFailedState,
  updateActiveVisitorServiceStatus,
  updateSidebarLastMsg,
} = {}) {
  const onWSMessage = async (msgData) => {
    // 1. 过滤空值与心跳等非对象类型（如格式 1 'pong'），严防误入普通消息渲染分支
    if (!msgData || typeof msgData !== 'object' || msgData.messageType == '-1') return;
    // 拦截服务端错误响应（如插件不可用），禁止进入聊天流，改为 Toast 提示
    if (isPluginUnavailablePayload(msgData)) {
      const activeSidForError = activeSession.value ? String(activeSession.value.id) : null;
      if (activeSidForError) {
        const restoredText = await removePluginUnavailableSentMessages(activeSidForError);
        if (restoredText) {
          messageText.value = restoredText;
        }
      }
      ElMessageBox.alert(`${failedPluginMessage} ${msgData.msg},会话暂无法显示`, '提示', {
        type: 'warning',
        confirmButtonText: '我知道了',
        showClose: false,
        closeOnClickModal: false,
        closeOnPressEscape: false,
      }).then(() => {
        handleRefresh();
      }).catch(() => {});
      return;
    }

    const activeSid = activeSession.value ? String(activeSession.value.id) : null;
    const action = getMessageAction(msgData);
    // 2. 兼容提取：不论是在最外层还是嵌套在 data 内层中，提取最精准的 incomingSid
    const incomingSid = String(
      msgData.messageSessionId ||
      msgData.privateSessionId ||
      (msgData.data && typeof msgData.data === 'object' ? (msgData.data.messageSessionId || msgData.data.privateSessionId) : '') ||
      ''
    );
    // 对于已读事件，readId 是一个数字或字符串形式的会话 ID
    const readId = String(msgData.data && typeof msgData.data !== 'object' ? msgData.data : '');

    switch (action) {
      case 'INPUTTING':
        // 正在输入（处理方法内部已实现对 data 的自动读取）
        handleInputtingMessage(msgData);
        break;

      case 'READ_CLEAR': {
        // 客服已读 / 对方已读会话
        const readData = (msgData.data && typeof msgData.data === 'object') ? msgData.data : {};
        const targetSid = incomingSid || readId || String(readData?.sessionId || readData?.messageSessionId || '');
        if (activeSid && (!targetSid || targetSid === activeSid)) {
          const readAccountId = String(
            readData?.readAccountId ?? readData?.accountId ?? readData?.userId ?? readData?.sendId ?? readData?.fromId ??
            msgData?.readAccountId ?? msgData?.accountId ?? msgData?.userId ?? ''
          ).trim();
          const readAccountName = String(
            readData?.readAccountName ?? readData?.accountName ?? readData?.nickname ?? readData?.name ??
            msgData?.readAccountName ?? msgData?.accountName ?? ''
          ).trim();

          messages.value.forEach(m => {
            if (isSelf(m)) {
              if (isGroupChatActive.value) {
                if (readAccountId) {
                  appendMessageReader(m, readAccountId, readAccountName);
                }
              } else {
                markMessageRead(m);
              }
            }
          });
        }
        break;
      }

      case 'READ_MSG': {
        // 对方已读回执：{ sessionId, readAccountId, readAccountName, readMsgId }
        // readMsgId 对应已发送消息的 id/messageId/contextId；逐条事件累计出“谁已读”明细
        const readData = (msgData.data && typeof msgData.data === 'object') ? msgData.data : msgData;
        const readMsgId = String(readData?.readMsgId ?? readData?.msgId ?? readData?.id ?? readData?.messageId ?? msgData?.readMsgId ?? '').trim();
        const readAccountId = String(
          readData?.readAccountId ?? readData?.accountId ?? readData?.userId ?? readData?.sendId ?? readData?.fromId ??
          msgData?.readAccountId ?? msgData?.accountId ?? msgData?.userId ?? ''
        ).trim();
        const readAccountName = String(
          readData?.readAccountName ?? readData?.accountName ?? readData?.nickname ?? readData?.name ??
          msgData?.readAccountName ?? msgData?.accountName ?? ''
        ).trim();
        if (!readAccountId) break;

        if (readAccountName) {
          senderNameMap.value = { ...senderNameMap.value, [readAccountId]: readAccountName };
        }
        if (readMsgId) {
          const targetMsg = messages.value.find((m) => {
            const candidates = [m?.id, m?.messageId, m?.contextId]
              .map((v) => (v === null || v === undefined ? '' : String(v)));
            return candidates.includes(readMsgId);
          });
          if (targetMsg && isSelf(targetMsg)) {
            appendMessageReader(targetMsg, readAccountId, readAccountName);
          }
        } else {
          messages.value.forEach((m) => {
            if (isSelf(m)) {
              appendMessageReader(m, readAccountId, readAccountName);
            }
          });
        }
        break;
      }

      case 'REVOKE': {
        const sid = incomingSid || activeSid;
        // 兼容最外层与内层 data 对象的 contextId, id, messageId 提取进行精准撤回
        const targetMsg = messages.value.find(m => {
          const msgId = msgData.id || msgData.messageId || (msgData.data && typeof msgData.data === 'object' ? (msgData.data.id || msgData.data.messageId) : null);
          const msgContextId = msgData.contextId || (msgData.data && typeof msgData.data === 'object' ? msgData.data.contextId : null) || (typeof msgData.data === 'string' ? msgData.data : null);
          return (msgContextId && m.contextId === msgContextId) ||
            (msgId && m.id === msgId) ||
            (msgData.messageId && m.contextId === msgData.messageId);
        });
        if (targetMsg) {
          targetMsg.messageStatus = 2;
          idbUpsertMessage(sid, targetMsg);
        }
        break;
      }

      case 'VISITOR_ONLINE':
        updateActiveVisitorServiceStatus(msgData);
        await loadSessions(resolveSessionListParams());
        break;

      case 'VISITOR_OFFLINE':
        updateActiveVisitorServiceStatus(msgData);
        break;

      case 'SESSION_TAKEN':
        // 进线 与 客服接线（重新加载会话列表）
        await loadSessions(resolveSessionListParams());
        break;

      case 'SESSION_SYNC': { //同步消息会话
        const realMsg = (msgData.data && typeof msgData.data === 'object') ? msgData.data : msgData;
        const selfMessage = isSelf(realMsg);
        const sessionUpdated = moveSessionToFrontWithPatch(incomingSid, {
          lastContent: realMsg.content,
          lastTime: realMsg.createTime,
          lastMessageType: realMsg.messageType,
        });
        if (!sessionUpdated) {
          await loadSessions(resolveSessionListParams());
        }
        if (activeSid && incomingSid === activeSid) {
          await confirmLocalMessageFromServerMessage(realMsg, incomingSid);
        } else if (selfMessage && incomingSid) {
          await confirmCachedMessageFromServerMessage(realMsg, incomingSid);
        }
        break;
      }

      case 'CHAT_MSG':
      default: {
        // 3. 核心解包：针对普通新消息，若是含有内层 data 对象，自动解包获取真实的消息主体
        const realMsg = (msgData.data && typeof msgData.data === 'object') ? msgData.data : msgData;
        const selfMessage = isSelf(realMsg);
        const incomingPluginId = getMessagePluginId(msgData);
        const currentPluginMessage = isCurrentPluginMessage(incomingPluginId);
        // ── 群聊消息处理：定位所属群聊（报文 groupId 优先，其次按已加载的群会话 ID 映射） ──
        const groupKey = getMessageGroupKey(msgData) ||
          (incomingSid ? (groupSessionKeyBySessionId.get(incomingSid) || '') : '');
        const isActiveGroupSessionMessage = isGroupChatActive.value &&
          !!activeSid && incomingSid === activeSid;

        if (groupKey && !isActiveGroupSessionMessage) {
         // 未选中群聊收到新消息：本地立即更新最后一条消息并置顶，未读红点 +1
          if (!patchGroupByNewMessage(groupKey, realMsg, selfMessage)) {
                      // 本地列表没有该群（例如列表尚未加载）：刷新群聊列表兜底
            await loadGroupChatList();
          }
          break;
        }
        if (isActiveGroupSessionMessage) {
          // 选中当前群聊会话收到消息：立即触发已读接口 → 刷新 myList → 清空该群未读红点
          clearReadSessionTimer(incomingSid);
          void handleActiveGroupMessageRead(
            incomingSid,
            selfMessage,
            groupKey || activeGroupId.value || activePluginId.value
          );
        }

        const sessionPatch = {
          lastContent: realMsg.content,
          lastTime: realMsg.createTime,
          lastMessageType: realMsg.messageType,
        };
        const shouldAddUnread = !selfMessage && incomingSid !== activeSid;
        if (shouldAddUnread && currentPluginMessage) {
          const currentSession = sessions.value.find(s => String(s.id) === incomingSid);
          sessionPatch.user2Unread = Number(currentSession?.user2Unread || 0) + 1;
        }
        const sessionUpdated = currentPluginMessage
          ? moveSessionToFrontWithPatch(incomingSid, sessionPatch, incomingPluginId || activePluginId.value)
          : false;
        if (!currentPluginMessage && shouldAddUnread) {
          adjustPluginUnreadCount(incomingPluginId, 1);
        }
        if (currentPluginMessage && !sessionUpdated) {
          await loadSessions(resolveSessionListParams());
        }

        if (currentPluginMessage && activeSid && incomingSid === activeSid) {
          if (!selfMessage) {
            clearTypingPreview(activeSid, TYPING_CLEAR_REASONS.REAL_MESSAGE);
          }

          const incomingMessageKey = getIncomingMessageKey(realMsg, incomingSid || activeSid);
          if (incomingMessageKey && processingIncomingMessageKeys.has(incomingMessageKey)) break;
          if (incomingMessageKey) processingIncomingMessageKeys.add(incomingMessageKey);

          try {
            // ── 情形一：自己发的消息（服务端回包），从 FIFO 队列出队匹配 temp 消息 ──
            if (selfMessage && realMsg.contextId) {
              const pendingCtx = realMsg.contextId;
              const reIdx = messages.value.findIndex(m => m.contextId === pendingCtx && m.sendPending && !m.sendFailed);
              if (reIdx !== -1) {
                const localPendingMsg = messages.value[reIdx];
                const decryptedMsg = await decryptMessageForRender({ ...realMsg, contextId: realMsg.contextId || pendingCtx });
                const renderMsg = hasRenderableMessageText(decryptedMsg) ? decryptedMsg : {
                  ...realMsg,
                  content: localPendingMsg.content,
                  translatedContent: localPendingMsg.translatedContent || '',
                };
                const decoratedMsg = await decorateIncomingMessage(renderMsg);
                const displayMsg = {
                  ...decoratedMsg,
                  contextId: decoratedMsg.contextId || pendingCtx,
                  fileName: decoratedMsg.fileName || localPendingMsg.fileName || '',
                  sendFailed: false,
                  sendPending: false,
                  showRetryPopover: false,
                };
                updateSidebarLastMsg(
                  displayMsg.content || displayMsg.translatedContent || realMsg.content,
                  displayMsg.messageType ?? realMsg.messageType
                );
                messages.value.splice(reIdx, 1, displayMsg);
                removePendingSentContext(pendingCtx);
                clearSendPendingState(pendingCtx);
                syncSessionFailedState(incomingSid, messages.value);
                await idbUpsertMessage(incomingSid, displayMsg);
                break;
              }
            }

            if (selfMessage && pendingSentContextIds.length > 0) {
              const pendingCtx = pendingSentContextIds.shift(); // FIFO 出队
              const reIdx = messages.value.findIndex(m => m.contextId === pendingCtx);
              const localPendingMsg = reIdx !== -1 ? messages.value[reIdx] : null;
              const decryptedMsg = await decryptMessageForRender({ ...realMsg, contextId: realMsg.contextId || pendingCtx });
              const renderMsg = hasRenderableMessageText(decryptedMsg) ? decryptedMsg : {
                ...realMsg,
                content: localPendingMsg?.content || realMsg.content,
                translatedContent: localPendingMsg?.translatedContent || realMsg.translatedContent || '',
              };
              const displayMsg = await decorateIncomingMessage(renderMsg);
              displayMsg.contextId = displayMsg.contextId || pendingCtx;
              displayMsg.fileName = displayMsg.fileName || localPendingMsg?.fileName || '';
              displayMsg.sendFailed = false;
              displayMsg.sendPending = false;
              displayMsg.showRetryPopover = false;
              updateSidebarLastMsg(
                displayMsg.content || displayMsg.translatedContent || realMsg.content,
                displayMsg.messageType ?? realMsg.messageType
              );
              // displayMsg.readList = true;
              // await 后再次查找，防止 splice 位置偏移
              if (reIdx !== -1) {
                messages.value.splice(reIdx, 1, displayMsg); //原地替换 temp
                syncSessionFailedState(incomingSid, messages.value);
              } else if (!hasRenderedMessage(realMsg, incomingSid)) {
                            // temp 已被别处清理，但消息未存在则补 push
                messages.value.push(displayMsg);
                applyRenderedMessageLimit();
                syncSessionFailedState(incomingSid, messages.value);
                nextTick(scrollToBottom);
              }
              removePendingSentContext(pendingCtx);
              clearSendPendingState(pendingCtx);
              await idbUpsertMessage(incomingSid, displayMsg);
              break; // 跳出 switch，不再走接收消息逻辑
            }
            // await 后二次确认，防止两次 onmessage 同时通过第一次检查
            // 先检查（await 前），再 await，再二次检查（防止并发竞态双 push）
            if (!hasRenderedMessage(realMsg, incomingSid)) {
              const decryptedMsg = await decryptMessageForRender(realMsg);
              if (!hasRenderableMessageText(decryptedMsg)) break;
              const displayMsg = await decorateIncomingMessage(decryptedMsg);
              updateSidebarLastMsg(
                displayMsg.content || displayMsg.translatedContent || realMsg.content,
                displayMsg.messageType ?? realMsg.messageType
              );
              markMessageRead(displayMsg);
                        // await 后二次确认，防止两次 onmessage 同时通过第一次检查
              if (!hasRenderedMessage(realMsg, incomingSid)) {
                messages.value.push(displayMsg);
                applyRenderedMessageLimit();
                syncSessionFailedState(incomingSid, messages.value);
                await resolveSenderNames([displayMsg]);
                await idbUpsertMessage(incomingSid, displayMsg);
                nextTick(scrollToBottom);
                if (!isGroupChatActive.value) {
                  scheduleReadSession(incomingSid);
                }
              }
            }
          } finally {
            if (incomingMessageKey) processingIncomingMessageKeys.delete(incomingMessageKey);
          }
        } else if (currentPluginMessage && selfMessage && incomingSid) {
          await confirmCachedMessageFromServerMessage(realMsg, incomingSid);
        }
        break;
      }
    }
  };

  return {
    onWSMessage,
  };
}
