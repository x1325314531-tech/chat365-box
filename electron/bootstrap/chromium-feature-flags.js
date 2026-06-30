'use strict';

/**
 * 禁用 WebAuthn / 通行密钥相关能力，避免登录 Meta(X/Facebook/Instagram)、X 等平台时
 * 频繁弹出 Windows「使用通行密钥登录」系统对话框。
 * 须在 app ready 之前调用。
 */
const PASSKEY_RELATED_DISABLED_FEATURES = [
  'WebAuthentication',
  'WebAuthenticationUseNativeWinApi',
  'WebAuthenticationImmediateGet',
  'WebAuthenticationImmediateGetAutoselect',
  'WebAuthenticationPasskeyUpgrade',
  'WebAuthenticationCableWin',
].join(',');

function applyChromiumFeatureFlags(app) {
  app.commandLine.appendSwitch('disable-features', PASSKEY_RELATED_DISABLED_FEATURES);
  app.commandLine.appendSwitch('disable-blink-features', 'WebAuthentication');
}

module.exports = {
  applyChromiumFeatureFlags,
};
