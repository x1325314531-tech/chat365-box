import { nextTick } from 'vue';
import { ElMessage } from 'element-plus';
import { getMessageList } from '@/api/box/imService';

const getHistoryMessageId = (msg) => String(msg?.id || msg?.messageId || '').trim();
const getHistoryContextId = (msg) => String(msg?.contextId || '').trim();
const getHistoryCreateTime = (msg) => String(msg?.createTime || msg?.sendTime || msg?.time || '').trim();
const getHistoryContent = (msg) => String(msg?.content || msg?.message || msg?.text || msg?.translatedContent || msg?.originalContent || '').trim();

const isSameHistoryMessage = (msg, target) => {
  const targetId = getHistoryMessageId(target);
  if (targetId && targetId === getHistoryMessageId(msg)) return true;

  const targetContextId = getHistoryContextId(target);
  if (targetContextId && targetContextId === getHistoryContextId(msg)) return true;

  const targetTime = getHistoryCreateTime(target);
  const targetContent = getHistoryContent(target);
  return !!targetTime && targetTime === getHistoryCreateTime(msg) && targetContent === getHistoryContent(msg);
};

export function useHistoryLocate({
  activeSession,
  decorateMessagesForDisplay,
  domRefs,
  messages,
  pagination,
} = {}) {
  const loadHistoryMessages = async () => {
    if (pagination.loading || !pagination.hasMore) return;

    pagination.loading = true;
    const nextPage = pagination.pageNum + 1;
    const el = domRefs.messageList?.value;
    const oldScrollHeight = el.scrollHeight;

    try {
      const res = await getMessageList({
        sessionId: activeSession.value.id,
        pageNum: nextPage,
        pageSize: pagination.pageSize,
      });
      const records = res.data.records || res.data || [];
      if (records.length < pagination.pageSize) {
        pagination.hasMore = false;
      }
      if (records.length > 0) {
        const ordered = [...records].reverse();
        const decorated = await decorateMessagesForDisplay(ordered);
        messages.value = [...decorated, ...messages.value];
        pagination.pageNum = nextPage;
        nextTick(() => {
          el.scrollTop = el.scrollHeight - oldScrollHeight;
        });
      }
    } catch (e) {
      console.error('加载历史记录失败:', e);
    } finally {
      pagination.loading = false;
    }
  };

  const handleScroll = async (e) => {
    const el = e.target;
    if (el.scrollTop <= 0 && pagination.hasMore && !pagination.loading && activeSession.value) {
      await loadHistoryMessages();
    }
  };

  const findHistoryMessageElement = (target) => {
    const container = domRefs.messageList?.value;
    if (!container) return null;
    const targetId = getHistoryMessageId(target);
    const targetContextId = getHistoryContextId(target);
    const targetTime = getHistoryCreateTime(target);
    const nodes = container.querySelectorAll('.message-wrapper');
    return Array.from(nodes).find((node) => (
      (targetId && String(node.dataset.messageId || '') === targetId)
      || (targetContextId && String(node.dataset.contextId || '') === targetContextId)
      || (targetTime && String(node.dataset.createTime || '') === targetTime)
    )) || null;
  };

  const scrollToHistoryMessageElement = async (target) => {
    await nextTick();
    const node = findHistoryMessageElement(target);
    if (!node) return false;
    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    node.classList.add('history-locate-highlight');
    window.setTimeout(() => node.classList.remove('history-locate-highlight'), 1600);
    return true;
  };

  const locateHistoryMessage = async (target) => {
    if (!activeSession.value || !target) return;
    if (String(target.sessionId || activeSession.value.id) !== String(activeSession.value.id)) {
      ElMessage.warning('该历史消息不属于当前会话');
      return;
    }

    let matched = messages.value.find((msg) => isSameHistoryMessage(msg, target));
    let attempts = 0;
    while (!matched && pagination.hasMore && attempts < 20) {
      attempts += 1;
      await loadHistoryMessages();
      matched = messages.value.find((msg) => isSameHistoryMessage(msg, target));
    }

    const ok = await scrollToHistoryMessageElement(matched || target);
    if (!ok) {
      ElMessage.warning('未能定位到该历史消息，可能已不在当前会话记录中');
    }
  };

  return {
    handleScroll,
    loadHistoryMessages,
    locateHistoryMessage,
  };
}
