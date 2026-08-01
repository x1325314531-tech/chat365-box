export const SCRIPT_GUIDE_DEBUG_KEY = 'chat365:scriptGuideDebug';

const isEnabledValue = (value) => ['1', 'true', 'yes', 'on'].includes(
  String(value || '').trim().toLowerCase()
);

export const isScriptGuideDebugEnabled = () => {
  if (typeof window === 'undefined') return false;
  if (window.__CHAT365_SCRIPT_GUIDE_DEBUG__ === true) return true;
  return isEnabledValue(window.localStorage?.getItem(SCRIPT_GUIDE_DEBUG_KEY));
};

export const debugLog = (...args) => {
  if (isScriptGuideDebugEnabled()) console.log(...args);
};

export const debugWarn = (...args) => {
  if (isScriptGuideDebugEnabled()) console.warn(...args);
};

export const debugError = (...args) => {
  if (isScriptGuideDebugEnabled()) console.error(...args);
};
