// Call scene offlinePushInfo (flat structure per TUICallKit SDK)
interface CallOfflinePushInfo {
  title?: string;
  description?: string;
  iOSSound?: string;
  androidSound?: string;
  androidOPPOChannelID?: string;
  androidXiaoMiChannelID?: string;
  androidFCMChannelID?: string;
  ignoreIOSBadge?: string;
  isDisablePush?: string;
}

// User-facing config type
interface OfflinePushInfoConfig {
  // CALL scene: static config only
  callOfflinePushInfo?: CallOfflinePushInfo;
}

export type {
  CallOfflinePushInfo,
  OfflinePushInfoConfig,
}
