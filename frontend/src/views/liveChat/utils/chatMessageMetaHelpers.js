import { getMessageStatusText } from './chatMessageDisplayHelpers';

export const buildMessageKey = (msg, content = String(msg?.content || '')) =>
  msg?.id || msg?.tempId || msg?.contextId || `${msg?.createTime || ''}:${content}`;

export const buildMessageMeta = (msg, options) => {
  const {
    activeSession,
    getChatFileName,
    getMaskedFileNameParts,
    getMessageReadAccounts,
    getMessageUnreadAccounts,
    getMsgAvatarLabel,
    getMsgAvatarTheme,
    getMsgAvatarTitle,
    getReadNamesText,
    getReaderDisplayName,
    isAllGroupMembersRead,
    isGroupChatActive,
    isMessageRead,
    isMultipartServiceMessage,
    isSelf,
    senderNameMap,
    userInfo,
  } = options;

  const selfMessage = isSelf(msg);
  const messageRead = isMessageRead(msg);
  const canShowGroupReceipt = selfMessage && isGroupChatActive && !msg?.sendFailed && !msg?.sendPending;
  const readAccounts = canShowGroupReceipt ? getMessageReadAccounts(msg) : [];
  const unreadAccounts = canShowGroupReceipt ? getMessageUnreadAccounts(msg, readAccounts) : [];
  const showReadReceipt = readAccounts.length > 0;
  const showAllReadStatus = showReadReceipt && isAllGroupMembersRead(readAccounts);
  const statusText = showReadReceipt
    ? ''
    : getMessageStatusText(msg, { isSelfMessage: selfMessage, isRead: messageRead });
  const avatarTitle = getMsgAvatarTitle(msg);
  const multipartServiceMessage = isMultipartServiceMessage(msg);
  const content = String(msg?.content || '');
  const fileNameParts = getMaskedFileNameParts(getChatFileName(msg));

  return {
    key: buildMessageKey(msg, content),
    isSelf: selfMessage,
    wrapperClass: [
      selfMessage ? 'is-self' : 'is-other',
      { 'is-system': msg?.messageType == 21 || msg?.messageStatus == 2 },
    ],
    messageId: msg?.id || msg?.messageId || '',
    contextId: msg?.contextId || '',
    createTime: msg?.createTime || '',
    canContextMenu: selfMessage && msg?.messageStatus != 2,
    avatarTheme: getMsgAvatarTheme(msg),
    avatarTitle,
    avatarLabel: getMsgAvatarLabel(msg),
    showAccountName: msg?.messageStatus == 1 && multipartServiceMessage,
    accountName: selfMessage ? '' : avatarTitle,
    originText: selfMessage ? msg?.translatedContent : content,
    previewSrcList: content ? [content] : [],
    fileName: fileNameParts.displayBaseName,
    fileExtName: fileNameParts.ext,
    fileFullName: fileNameParts.fullName,
    revokeName: selfMessage
      ? (userInfo?.name || userInfo?.nickname || '\u6211')
      : (
        senderNameMap?.[String(msg?.sendId || '')] ||
        msg?.sendName ||
        msg?.accountName ||
        (!isGroupChatActive ? activeSession?.remark : '') ||
        (avatarTitle !== 'U' && avatarTitle !== 'ME' ? avatarTitle : '') ||
        '\u5bf9\u65b9'
      ),
    showStatus: Boolean(statusText),
    statusText,
    statusClass: messageRead ? 'is-read' : 'is-unread',
    showReadReceipt,
    showAllReadStatus,
    readAccounts,
    readCount: readAccounts.length,
    unreadAccounts,
    unreadCount: unreadAccounts.length,
    readNamesText: showReadReceipt ? getReadNamesText(readAccounts, readAccounts.length, getReaderDisplayName) : '',
  };
};

export const buildFallbackMessageMeta = (msg, options) => {
  const {
    getChatFileName,
    getMaskedFileNameParts,
    getMsgAvatarLabel,
    getMsgAvatarTheme,
    getMsgAvatarTitle,
    isSelf,
  } = options;

  const fileName = getChatFileName(msg);
  const fileNameParts = getMaskedFileNameParts(fileName);

  return {
    key: buildMessageKey(msg),
    isSelf: isSelf(msg),
    wrapperClass: [isSelf(msg) ? 'is-self' : 'is-other'],
    messageId: msg?.id || msg?.messageId || '',
    contextId: msg?.contextId || '',
    createTime: msg?.createTime || '',
    canContextMenu: false,
    avatarTheme: getMsgAvatarTheme(msg),
    avatarTitle: getMsgAvatarTitle(msg),
    avatarLabel: getMsgAvatarLabel(msg),
    showAccountName: false,
    accountName: '',
    originText: msg?.content || '',
    previewSrcList: msg?.content ? [msg.content] : [],
    fileName: fileNameParts.displayBaseName,
    fileExtName: fileNameParts.ext,
    fileFullName: fileName,
    revokeName: '',
    showStatus: false,
    statusText: '',
    statusClass: 'is-unread',
    showReadReceipt: false,
    showAllReadStatus: false,
    readAccounts: [],
    readCount: 0,
    unreadAccounts: [],
    unreadCount: 0,
    readNamesText: '',
  };
};
