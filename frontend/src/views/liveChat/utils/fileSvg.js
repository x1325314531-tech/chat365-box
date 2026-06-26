export const fileTypeMap = {
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'],
  video: ['mp4', 'mkv', 'avi', 'mov'],
  audio: ['mp3', 'wav', 'flac'],
  excel: ['xls', 'xlsx'],
  word: ['doc', 'docx'],
  pdf: ['pdf'],
  zip: ['zip', 'rar', '7z'],
};

const fileTypeColorMap = {
  image: '#22c55e',
  video: '#8b5cf6',
  audio: '#06b6d4',
  excel: '#16a34a',
  word: '#2563eb',
  pdf: '#ef4444',
  zip: '#f59e0b',
  file: '#64748b',
};

export const getFileNameByUrl = (value, fallback = '未知文件') => {
  if (!value) return fallback;
  const clean = String(value).split('?')[0].split('#')[0];
  const decoded = (() => {
    try {
      return decodeURIComponent(clean);
    } catch (_) {
      return clean;
    }
  })();
  return decoded.split(/[\\/]/).pop() || fallback;
};

export const getFileExt = (value) => {
  const name = getFileNameByUrl(value, '');
  const matched = /\.([^.]+)$/.exec(name);
  return matched ? matched[1].toLowerCase() : '';
};

export const getFileTypeByExt = (ext) => {
  const normalizedExt = String(ext || '').toLowerCase();
  const matched = Object.entries(fileTypeMap).find(([, extensions]) => extensions.includes(normalizedExt));
  return matched?.[0] || 'file';
};

export const getFileTypeByUrl = (value) => getFileTypeByExt(getFileExt(value));

const escapeSvgText = (value) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const getFileSvg = (value, options = {}) => {
  const ext = String(options.ext || getFileExt(value) || 'FILE').toUpperCase().slice(0, 5);
  const type = options.type || getFileTypeByExt(ext.toLowerCase());
  const color = options.color || fileTypeColorMap[type] || fileTypeColorMap.file;
  const label = escapeSvgText(ext);

  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 48" fill="none">
  <path d="M7 2h18l10 10v30a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4Z" fill="${color}"/>
  <path d="M25 2v9a2 2 0 0 0 2 2h8" fill="rgba(255,255,255,0.35)"/>
  <text x="20" y="33" text-anchor="middle" fill="#fff" font-size="8" font-weight="700" font-family="Arial, sans-serif" dominant-baseline="middle">${label}</text>
</svg>`.trim();
};

export const getFileSvgDataUrl = (value, options = {}) =>
  `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(getFileSvg(value, options))}`;
