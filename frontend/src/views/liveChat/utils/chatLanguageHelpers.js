export const normalizeLangCode = (code, fallback = '') => {
  if (code === undefined || code === null || String(code).trim() === '') return fallback;
  const raw = String(code).trim();
  const lower = raw.toLowerCase();
  const map = {
    'zh-cn': 'zh',
    'zh-hans': 'zh',
    'zh-tw': 'zh-tw',
    'zh-hk': 'zh-tw',
    'en-us': 'en',
    'en-gb': 'en',
  };
  return map[lower] || lower || fallback;
};

export const getLanguageDisplayName = (code, languageOptions = [], fallback = '自动') => {
  const normalized = normalizeLangCode(code, '');
  if (!normalized || normalized === 'auto') return fallback;
  const matched = (languageOptions || []).find((item) => {
    const itemCode = normalizeLangCode(item?.code || item?.value || item?.key, '');
    return itemCode === normalized;
  });
  return matched?.displayName || matched?.name || matched?.label || String(code || '').toUpperCase();
};
