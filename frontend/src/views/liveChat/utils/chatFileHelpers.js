const DEFAULT_FILE_NAME = 'download';

const getBaseHref = () => {
  if (typeof window !== 'undefined' && window.location?.href) {
    return window.location.href;
  }
  return 'http://localhost/';
};

export const getChatFileName = (msg) => {
  const content = String(msg?.content || '').trim();
  const rawName = String(msg?.fileName || msg?.name || '').trim();
  if (rawName) return rawName;
  if (!content) return DEFAULT_FILE_NAME;

  try {
    const pathname = new URL(content, getBaseHref()).pathname;
    const baseName = pathname.split('/').filter(Boolean).pop();
    return baseName ? decodeURIComponent(baseName) : DEFAULT_FILE_NAME;
  } catch (_) {
    const baseName = content.split('?')[0].split('#')[0].split('/').filter(Boolean).pop();
    try {
      return baseName ? decodeURIComponent(baseName) : DEFAULT_FILE_NAME;
    } catch (_) {
      return baseName || DEFAULT_FILE_NAME;
    }
  }
};

export const getMaskedDownloadName = (name) => {
  const fileName = String(name || '');
  const extMatch = fileName.match(/(\.[^./\\]+)$/);
  const ext = extMatch ? extMatch[1] : '';
  const baseName = ext ? fileName.slice(0, -ext.length) : fileName;
  if (baseName.length <= 14) return `${baseName}${ext}`;
  return `${baseName.slice(0, 8)}******${baseName.slice(-6)}${ext}`;
};

export const getMaskedFileNameParts = (name) => {
  const fileName = String(name || '');
  const extMatch = fileName.match(/(\.[^./\\]+)$/);
  const ext = extMatch ? extMatch[1] : '';
  const baseName = ext ? fileName.slice(0, -ext.length) : fileName;
  const displayBaseName = baseName.length <= 10 ? baseName : `${baseName.slice(0, 18)}...`;
  return { displayBaseName, ext, fullName: fileName };
};
