import { ref } from 'vue';
import { getAccountProfilesByIds } from '@/api/box/imService';

export function useMessageDecorate({
  activeSession,
  currentUserId,
  decryptMessageForRender,
  idbUpsertMessage,
  isGroupChatActive,
  isSelf,
  isTextMessage,
  translateConfigNew,
  translateSettingForm,
  translateText,
  userInfo,
} = {}) {
  const senderNameMap = ref({});
  /** 会话接收方 ID：优先会话字段，否则取消息里的 recvId（与 WS 报文一致） */
  const getSessionRecvId = (msg) => {
    const session = activeSession.value;
    if (!session) return msg?.recvId ?? '';
    return session.recvId ?? session.user1Id ?? msg?.recvId ?? '';
  };

  const normalizeReadList = (readList) => {
    if (Array.isArray(readList)) {
      return readList
        .map((item) => {
          // 兼容对象条目（{accountId, accountName} 等），否则按字符串/数字处理
          if (item && typeof item === 'object') {
            return String(item.accountId ?? item.id ?? item.userId ?? item.readAccountId ?? '').trim();
          }
          return String(item).trim();
        })
        .filter(Boolean);
    }
    if (typeof readList === 'string') {
      return readList.split(',').map((item) => item.trim()).filter(Boolean);
    }
    return [];
  };

  const markMessageRead = (msg) => {
    if (!msg) return;
    // 群聊已读明细由 READ_MSG 维护，不使用 recvId 写入 readList（避免展示群虚拟账号如「用户测试三」）
    if (isGroupChatActive.value) return;
    const recvId = String(msg.recvId || getSessionRecvId(msg) || '').trim();
    if (!recvId) return;
    if (!msg.recvId) msg.recvId = recvId;

    const readList = normalizeReadList(msg.readList);
    if (!readList.includes(recvId)) {
      readList.push(recvId);
    }

    msg.readList = Array.isArray(msg.readList) ? readList : readList.join(',');
  };
  /** 规范化单个已读人条目为 { accountId, accountName }，兼容对象/纯 id 两种形态 */
  const normalizeReaderEntry = (item) => {
    if (item && typeof item === 'object') {
      const id = String(
        item.accountId ?? item.id ?? item.userId ?? item.readAccountId ?? ''
      ).trim();
      const name = String(
        item.accountName ?? item.name ?? item.nickname ?? item.userName ?? item.readAccountName ?? ''
      ).trim();
      return { accountId: id, accountName: name };
    }
    return { accountId: String(item ?? '').trim(), accountName: '' };
  };
   /**
 * 记录“对方已读”（READ_MSG）：维护 msg.readAccounts 明细（去重）与 readCount，
 * 并同步 readList 保证原有已读判断逻辑（isMessageRead 等）一致生效，同时落库 IndexedDB。
 */
/** 群聊已读列表需排除：当前客服账号；单聊模式排除对方虚拟 recvId/user1Id */
  const isExcludedReadAccount = (accountId) => {
    const aid = String(accountId ?? '').trim();
    if (!aid) return true;
    if (aid === String(currentUserId.value ?? '')) return true;
    const currentAccountId = String(userInfo.value?.accountId || userInfo.value?.id || '').trim();
    if (currentAccountId && aid === currentAccountId) return true;
    if (isGroupChatActive.value) {
      return false;
    }
    const session = activeSession.value;
    if (!session) return false;
    const recvId = String(session.recvId ?? session.user1Id ?? '').trim();
    return Boolean(recvId && aid === recvId);
  };

  const splitServiceIds = (raw) => {
    if (raw == null || raw === '') return [];
    if (Array.isArray(raw)) return raw.map((id) => String(id).trim()).filter(Boolean);
    return String(raw).split(/[,，\s]+/).map((id) => id.trim()).filter(Boolean);
  };
  /** 群聊中应回执已读的成员（multipartServiceId 去掉当前账号与群虚拟账号） */
  const getGroupExpectedReaderIds = () => {
    if (!isGroupChatActive.value) return [];
    const currentIds = new Set([
      String(currentUserId.value ?? ''),
      String(userInfo.accountId ?? ''),
      String(userInfo.id ?? ''),
    ].filter(Boolean));
    return splitServiceIds(activeSession.value?.multipartServiceId)
      .filter((id) => !currentIds.has(id) && !isExcludedReadAccount(id));
  };
  /** 是否群聊全员已读（已读人覆盖全部应读成员） */
  const isAllGroupMembersRead = (readAccounts = []) => {
    const expectedIds = getGroupExpectedReaderIds();
    if (!expectedIds.length) return false;
    const readIdSet = new Set(
      (readAccounts || []).map((r) => String(r?.accountId ?? '')).filter(Boolean)
    );
    return expectedIds.every((id) => readIdSet.has(String(id)));
  };

  const appendMessageReader = (msg, accountId, accountName) => {
    if (!msg) return;
    const aid = String(accountId ?? '').trim();
    if (!aid || isExcludedReadAccount(aid)) return;
    const name = String(accountName ?? '').trim();
    // 优先从 readList / readAccounts / readUserIds 补齐历史已读 id，保证 readAccounts 覆盖全部已读人
    if (!Array.isArray(msg.readAccounts) || !msg.readAccounts.length) {
      const rawList = msg.readList || msg.readUserIds || msg.reads || [];
      const listIds = normalizeReadList(rawList);
      const objectEntries = (Array.isArray(rawList) ? rawList : []).filter(
        (item) => item && typeof item === 'object'
      );
      const knownNames = new Map(
        objectEntries.map((item) => {
          const entry = normalizeReaderEntry(item);
          return [entry.accountId, entry.accountName];
        }).filter(([id]) => id)
      );
      msg.readAccounts = listIds
        .filter((id) => id && !isExcludedReadAccount(id))
        .map((id) => ({ accountId: id, accountName: knownNames.get(id) || senderNameMap.value?.[id] || '' }));
    }

    const existing = msg.readAccounts.find((r) => String(r?.accountId ?? '') === aid);
    if (existing) {
      if (name) existing.accountName = name;
    } else {
      msg.readAccounts.push({ accountId: aid, accountName: name });
    }
    msg.readAccounts = msg.readAccounts
      .filter((r) => !isExcludedReadAccount(r?.accountId))
      .map((r) => ({
        ...r,
        accountName: r.accountName || senderNameMap.value?.[r.accountId] || '',
      }));
    msg.readCount = msg.readAccounts.length;
     // 同步 readList，保留 readAccountName 便于缓存恢复与展示兜底
    msg.readList = msg.readAccounts.map((r) => ({
      readAccountId: r.accountId,
      readAccountName: r.accountName || '',
    }));
    // 触发响应式重算
    msg.readAccounts = [...msg.readAccounts];

    const sid = activeSession.value?.id != null ? String(activeSession.value.id) : '';
    if (sid) idbUpsertMessage(sid, msg);
  };

  const needsSenderProfileLookup = (msg) => {
    if (!msg || isSelf(msg) || !activeSession.value || !msg.sendId) return false;
    const recvId = getSessionRecvId(msg);
    if (!recvId) return true;
    return String(msg.sendId) !== String(recvId);
  };

  const pickProfileName = (profile) =>
    profile?.name || profile?.nickname || profile?.accountName || profile?.userName || '';

  const resolveSenderNames = async (list) => {
    if (!Array.isArray(list) || !list.length) return;
    const ids = [
      ...new Set(
        list
          .filter(needsSenderProfileLookup)
          .map((m) => String(m.sendId))
          .filter((id) => id && !senderNameMap.value[id])
      ),
    ];
    const multipartServiceId = activeSession.value.multipartServiceId;
    const serviceIdArr = multipartServiceId?.includes(',') ? multipartServiceId.split(',').filter(Boolean) : [multipartServiceId].filter(Boolean);
     // 2. 过滤出存在于 serviceIdArr 中的元素
    let matchedIds = ids.filter(id => serviceIdArr.includes(id));
    console.log('ids', ids);
    console.log('sserviceIdArr', serviceIdArr);
    console.log('matchedIds', matchedIds);

    if (!matchedIds.length) return;
    try {
      const res = await getAccountProfilesByIds(matchedIds);
      const profiles = Array.isArray(res.data) ? res.data : (res.data?.records || []);
      if (!profiles.length) return;
      const next = { ...senderNameMap.value };
      profiles.forEach((p) => {
        const id = String(p.accountId ?? p.id ?? '');
        const name = pickProfileName(p);
        if (id && name) next[id] = name;
      });
      senderNameMap.value = next;
    } catch (e) {
      console.warn('查询发送者资料失败', e);
    }
  };

  const getMsgAvatarLabel = (msg) => {
    if (isSelf(msg)) return 'ME';
    const sendId = String(msg.sendId || '');
    const profileName = senderNameMap.value[sendId];
    if (profileName) {
      return profileName.length <= 2
        ? profileName
        : profileName.substring(0, 1).toUpperCase();
    }
    return 'U';
  };

  const getMsgAvatarTitle = (msg) => {
    if (isSelf(msg)) return 'ME';
    const sendId = String(msg.sendId || '');
    const profileName = senderNameMap.value[sendId];
    if (profileName) {
      return profileName;
    }
    return 'U';
  };

  const getMsgAvatarTheme = (msg) => {
    if (isSelf(msg)) return 'ME';
    const sendId = String(msg.sendId || '');
    const profileName = senderNameMap.value[sendId];
    if (profileName) {
      return 'is-customer';
    }
    return 'is-other';
  };

  const buildReadNameMapFromList = (...readLists) => {
    const nameMap = new Map();
    readLists.forEach((readList) => {
      if (!Array.isArray(readList)) return;
      readList.forEach((item) => {
        if (!item || typeof item !== 'object') return;
        const entry = normalizeReaderEntry(item);
        if (entry.accountId && entry.accountName) nameMap.set(entry.accountId, entry.accountName);
      });
    });
    return nameMap;
  };

  const mergeReadReceiptFromCache = (cached, server) => {
    const toAccounts = (list) =>
      (Array.isArray(list) ? list : [])
        .map(normalizeReaderEntry)
        .filter((r) => r.accountId && !isExcludedReadAccount(r.accountId));

    const cachedAccounts = toAccounts(cached?.readAccounts);
    const serverAccounts = toAccounts(server?.readAccounts);
    const cachedHasNames = cachedAccounts.some((r) => r.accountName);
    const serverHasNames = serverAccounts.some((r) => r.accountName);

    let accounts = [];
    if (cachedAccounts.length && cachedHasNames) accounts = cachedAccounts;
    else if (serverAccounts.length && serverHasNames) accounts = serverAccounts;
    else if (cachedAccounts.length) accounts = cachedAccounts;
    else if (serverAccounts.length) accounts = serverAccounts;
    else {
      const listIds = [
        ...new Set([
          ...normalizeReadList(cached?.readList),
          ...normalizeReadList(server?.readList),
        ]),
      ].filter((id) => id && !isExcludedReadAccount(id));
      const nameMap = buildReadNameMapFromList(cached?.readList, server?.readList);
      accounts = listIds.map((id) => ({
        accountId: id,
        accountName: nameMap.get(id) || '',
      }));
    }

    if (!accounts.length) {
      return {
        readList: cached?.readList ?? server?.readList ?? null,
        readAccounts: null,
        readCount: 0,
      };
    }

    return {
      readAccounts: accounts,
      readCount: accounts.length,
      readList: accounts.map((r) => ({
        readAccountId: r.accountId,
        readAccountName: r.accountName || '',
      })),
    };
  };

  const hydrateReadAccountNames = async (list) => {
    if (!isGroupChatActive.value || !Array.isArray(list) || !list.length) return;

    const missingIds = new Set();
    list.forEach((msg) => {
      if (!isSelf(msg)) return;
      const accounts = Array.isArray(msg.readAccounts) ? msg.readAccounts : [];
      if (accounts.length) {
        accounts.forEach((r) => {
          const id = String(r?.accountId ?? '').trim();
          if (id && !String(r?.accountName ?? '').trim() && !senderNameMap.value[id]) {
            missingIds.add(id);
          }
        });
        return;
      }
      normalizeReadList(msg.readList).forEach((id) => {
        if (id && !isExcludedReadAccount(id) && !senderNameMap.value[id]) {
          missingIds.add(id);
        }
      });
    });
    if (!missingIds.size) return;

    try {
      const res = await getAccountProfilesByIds([...missingIds]);
      const profiles = Array.isArray(res.data) ? res.data : (res.data?.records || []);
      const nextMap = { ...senderNameMap.value };
      profiles.forEach((p) => {
        const id = String(p.accountId ?? p.id ?? '');
        const name = pickProfileName(p);
        if (id && name) nextMap[id] = name;
      });
      senderNameMap.value = nextMap;

      list.forEach((msg) => {
        if (!isSelf(msg)) return;
        let updated = false;
        if (Array.isArray(msg.readAccounts) && msg.readAccounts.length) {
          msg.readAccounts.forEach((r) => {
            const id = String(r?.accountId ?? '');
            if (id && !String(r?.accountName ?? '').trim() && nextMap[id]) {
              r.accountName = nextMap[id];
              updated = true;
            }
          });
        } else {
          const ids = normalizeReadList(msg.readList).filter((id) => !isExcludedReadAccount(id));
          if (ids.length) {
            msg.readAccounts = ids.map((id) => ({
              accountId: id,
              accountName: nextMap[id] || '',
            }));
            msg.readCount = msg.readAccounts.length;
            updated = true;
          }
        }
        if (updated && Array.isArray(msg.readAccounts) && msg.readAccounts.length) {
          msg.readList = msg.readAccounts.map((r) => ({
            readAccountId: r.accountId,
            readAccountName: r.accountName || '',
          }));
        }
      });
    } catch (e) {
      console.warn('查询已读人资料失败', e);
    }
  };

  const decorateIncomingMessage = async (msg) => {
    if (!isTextMessage(msg)) return msg;
    const sourceLang = translateSettingForm.sourceLanguage;
    const targetLang = translateSettingForm.targetLanguage;
    const receiveSettings = translateConfigNew.value.receiveSettings;

    if (!translateSettingForm.translateToggle || !translateSettingForm.receiveTranslate) return msg;
    if (!sourceLang || !targetLang || sourceLang === targetLang || msg.translatedContent) return msg;

    if (isSelf(msg)) {
      const originalContent = await translateText({
        text: msg.content,
        targetLang: receiveSettings.rec_LanguageTarget,
        fromLang: receiveSettings.rec_LanguageSource || 'auto',
      });
      if (!originalContent) return msg;
      return { ...msg, content: originalContent, translatedContent: msg.content };
    }

    const translatedContent = await translateText({
      text: msg.content,
      targetLang: receiveSettings.rec_LanguageTarget,
      fromLang: receiveSettings.rec_LanguageSource || 'auto',
    });
    if (!translatedContent) return msg;
    return { ...msg, translatedContent };
  };

  const decorateMessagesForDisplay = async (list) => {
    const decrypted = await Promise.all(list.map(async (item) => (await decryptMessageForRender(item)) || item));
    const decorated = await Promise.all(decrypted.map(item => decorateIncomingMessage(item)));
    await resolveSenderNames(decorated);
    return decorated;
  };

  return {
    appendMessageReader,
    decorateIncomingMessage,
    decorateMessagesForDisplay,
    getMsgAvatarLabel,
    getMsgAvatarTheme,
    getMsgAvatarTitle,
    getSessionRecvId,
    hydrateReadAccountNames,
    isAllGroupMembersRead,
    isExcludedReadAccount,
    markMessageRead,
    mergeReadReceiptFromCache,
    normalizeReadList,
    normalizeReaderEntry,
    resolveSenderNames,
    senderNameMap,
  };
}
