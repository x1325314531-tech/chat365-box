import { computed, ref } from 'vue';
import {
  buildCombinedReadIds,
  buildReadNameMap,
  hasPeerReadId,
  normalizeReaderEntry,
  normalizeReadList,
} from '../utils/chatReadReceiptHelpers';

const splitAccountIds = (value) => {
  if (Array.isArray(value)) {
    return value.map((id) => String(id).trim()).filter(Boolean);
  }
  if (value == null || value === '') return [];
  return String(value).split(/[,\uFF0C\s]+/).map((id) => id.trim()).filter(Boolean);
};

export const useChatReadReceipts = ({
  activeSession,
  isGroupChatActive,
  messages,
  senderNameMap,
  userInfo,
}) => {
  const messageReadListMap = computed(() => {
    const list = Array.isArray(messages.value) ? messages.value : [];
    const readMap = new Map();
    let latestPeerReadList = [];
    const currentAccountId = String(userInfo.value?.accountId || '').trim();

    for (let index = list.length - 1; index >= 0; index -= 1) {
      const msg = list[index];
      const readList = normalizeReadList(msg?.readList);
      if (readList.length) {
        readMap.set(msg, readList);
        if (hasPeerReadId(readList, currentAccountId)) latestPeerReadList = readList;
        continue;
      }
      readMap.set(
        msg,
        msg?.readList === null && index !== list.length - 1 && latestPeerReadList.length
          ? latestPeerReadList
          : []
      );
    }
    return readMap;
  });

  const getMessageReadList = (msg) => {
    return messageReadListMap.value.get(msg) || [];
  };

  const isMessageRead = (msg) => {
    const readList = getMessageReadList(msg);
    if (!readList.length) return false;
    return hasPeerReadId(readList, userInfo.value?.accountId);
  };

  const getSessionRecvId = () => {
    const session = activeSession.value;
    if (!session) return '';
    return String(session.recvId ?? session.user1Id ?? '').trim();
  };

  const shouldExcludeReadAccount = (reader) => {
    const accountId = String(reader?.accountId ?? '').trim();
    if (!accountId) return true;
    const currentAccountId = String(userInfo.value?.accountId || userInfo.value?.id || '').trim();
    if (accountId === currentAccountId) return true;
    if (isGroupChatActive.value) return false;
    const recvId = getSessionRecvId();
    return Boolean(recvId && accountId === recvId);
  };

  const getMessageReadAccounts = (msg) => {
    const rawList = msg?.readList || msg?.readUserIds || msg?.reads || [];
    const nameMap = buildReadNameMap(rawList);
    let accounts = [];
    if (Array.isArray(msg?.readAccounts) && msg.readAccounts.length) {
      accounts = msg.readAccounts.map(normalizeReaderEntry).filter((reader) => reader.accountId);
    } else {
      const listFromMap = getMessageReadList(msg);
      const combinedIds = buildCombinedReadIds(rawList, listFromMap);
      accounts = combinedIds.map((id) => ({
        accountId: String(id),
        accountName: nameMap.get(String(id)) || '',
      }));
    }
    return accounts
      .map((reader) => ({
        ...reader,
        accountName: reader.accountName || nameMap.get(reader.accountId) || senderNameMap.value?.[reader.accountId] || '',
      }))
      .filter((reader) => !shouldExcludeReadAccount(reader));
  };

  const getMessageUnreadAccounts = (msg, readAccounts = []) => {
    if (!isGroupChatActive.value) return [];
    const currentIds = new Set([
      String(userInfo.value?.accountId || ''),
      String(userInfo.value?.id || ''),
    ].filter(Boolean));
    const allIds = splitAccountIds(activeSession.value?.multipartServiceId);
    const readIdSet = new Set((readAccounts || []).map((reader) => String(reader?.accountId ?? '')).filter(Boolean));
    const unreadIds = allIds.filter((id) => (
      !currentIds.has(id) &&
      !readIdSet.has(id) &&
      !shouldExcludeReadAccount({ accountId: id })
    ));
    return unreadIds.map((id) => ({
      accountId: id,
      accountName: senderNameMap.value?.[id] || '',
    }));
  };

  const activeReceiptTabMap = ref({});
  const getReceiptTab = (msgKey) => activeReceiptTabMap.value[msgKey] || 'read';
  const setReceiptTab = (msgKey, tab) => {
    activeReceiptTabMap.value = { ...activeReceiptTabMap.value, [msgKey]: tab };
  };

  return {
    getMessageReadAccounts,
    getMessageReadList,
    getMessageUnreadAccounts,
    getReceiptTab,
    isMessageRead,
    setReceiptTab,
    shouldExcludeReadAccount,
  };
};
