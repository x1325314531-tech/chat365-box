export const normalizeReadList = (readList) => {
  if (Array.isArray(readList)) {
    return readList
      .map((item) => {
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

export const hasPeerReadId = (readList, currentAccountId = '') => {
  const currentId = String(currentAccountId || '').trim();
  return (readList || []).some((id) => id && id !== currentId);
};

export const normalizeReaderEntry = (item) => {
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

export const buildReadNameMap = (readList) => {
  const nameMap = new Map();
  if (!Array.isArray(readList)) return nameMap;
  readList.forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const entry = normalizeReaderEntry(item);
    if (entry.accountId && entry.accountName) {
      nameMap.set(entry.accountId, entry.accountName);
    }
  });
  return nameMap;
};

export const buildCombinedReadIds = (rawList, listFromMap) => {
  return [...new Set([...normalizeReadList(rawList), ...(listFromMap || [])])];
};

export const getReadNamesText = (accounts, count, getReaderDisplayName) => {
  const names = (accounts || [])
    .map((reader) => getReaderDisplayName(reader))
    .filter((name) => name && !name.startsWith('用户'));
  if (!names.length) return `${count}人已读`;
  const shown = names.slice(0, 2).join('、');
  if (count > 2) return `${shown} 等${count}人已读`;
  return `${shown} 已读`;
};
