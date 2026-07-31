'use strict';

/**
 * 禁用 Windows 原生 Passkey / Cable 相关能力，避免登录 X 等平台时
 * 弹出「使用通行密钥登录」且标注请求来自不受信任的 electron.exe。
 *
 * 不要全局 disable blink WebAuthentication（保留 PublicKeyCredential 能力面）。
 * 实际 Passkey 由 xSessionHardening 的 permission deny 拦截。
 * 须在 app ready 之前调用。
 */
const PASSKEY_RELATED_DISABLED_FEATURES = [
  'WebAuthenticationUseNativeWinApi',
  'WebAuthenticationImmediateGet',
  'WebAuthenticationImmediateGetAutoselect',
  'WebAuthenticationPasskeyUpgrade',
  'WebAuthenticationCableWin',
].join(',');

function applyChromiumFeatureFlags(app) {
  app.commandLine.appendSwitch('disable-features', PASSKEY_RELATED_DISABLED_FEATURES);
}

module.exports = {
  applyChromiumFeatureFlags,
};
