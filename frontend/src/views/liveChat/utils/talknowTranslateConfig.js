import { Renderer, ipc } from '@/utils/ipcRenderer';

/**
 * TalkNow 平台标识常量
 * 用于区分不同平台的翻译配置
 */
export const TALKNOW_PLATFORM = 'talknow';

/**
 * 翻译类型枚举
 * 定义不同的翻译模式和处理方式
 * @enum {number}
 */
export const Chat365FyType = {
  NONE: 0,              // 不翻译
  NONE_CHECK_CN: 9,     // 不翻译（检查中文）
  NORMAL_DIRECT: 1,     // 普通翻译-直接发送
  NORMAL_PREVIEW: 2,    // 普通翻译-预览模式
  AI_DIRECT: 5,         // AI翻译-直接发送
  AI_PREVIEW: 7,        // AI翻译-预览模式
  AI_POLISH: 6,         // AI翻译-润色模式
};

/**
 * 翻译类型选项列表
 * 用于下拉选择器等UI组件的数据源
 * @type {Array<{value: number, label: string}>}
 */
export const Chat365FyOptions = [
  { value: Chat365FyType.NONE_CHECK_CN, label: '不翻译' },
  { value: Chat365FyType.NORMAL_DIRECT, label: '普通翻译(直发)' },
  { value: Chat365FyType.NORMAL_PREVIEW, label: '普通翻译(预览)' },
  { value: Chat365FyType.AI_DIRECT, label: 'AI翻译(直发)' },
  { value: Chat365FyType.AI_PREVIEW, label: 'AI翻译(预览)' },
  { value: Chat365FyType.AI_POLISH, label: 'AI翻译(润色)' },
];

/**
 * 规范化翻译类型值
 * 验证输入值是否为合法的翻译类型，如果不合法则返回默认值
 * @param {number|string} value - 待验证的翻译类型值
 * @returns {number} 合法的翻译类型值，默认为 NORMAL_DIRECT(1)
 */
export function normalizeFyType(value) {
  const raw = Number(value);  // 转换为数字类型
  const allowed = new Set([0, 1, 2, 5, 6, 7, 9]);  // 允许的翻译类型值集合
  return allowed.has(raw) ? raw : Chat365FyType.NORMAL_DIRECT;  // 验证并返回
}

/**
 * 构建 TalkNow 会话配置的唯一键
 * 用于区分不同插件和会话的翻译配置
 * @param {string} pluginId - 插件ID
 * @param {string} sessionId - 会话ID
 * @returns {string} 格式化的会话键，如 'talknow_plugin123_session456'
 */
export function buildTalknowSessionKey(pluginId, sessionId) {
  if (!pluginId || !sessionId) return '';
  return `talknow_${pluginId}_${sessionId}`;
}

/**
 * 获取翻译配置
 * 根据会话键获取对应的翻译配置，如果没有会话键则获取全局配置
 * 独立配置存储在 session.db，全局配置使用 translateConfig_V3_talknow
 * @param {string} [sessionKey] - 可选的会话键
 * @returns {Promise<Object>} 翻译配置对象
 */
export async function fetchTranslateConfigNew(sessionKey) {
  if (!sessionKey) {
    // 获取平台全局配置
    return ipc.invoke('controller.translateConfigCtr.getTranslateConfigNew', {
      platform: TALKNOW_PLATFORM,
    });
  }
  // 获取指定会话的独立配置
  return ipc.invoke('controller.translateConfigCtr.getTranslateConfigNew', {
    platform: TALKNOW_PLATFORM,
    sessionKey,
  });
}

/**
 * 获取指定平台的翻译类型配置
 * @param {string} [sessionKey] - 可选的会话键
 * @returns {Promise<number>} 翻译类型值
 */
export async function fetchFyTypeByPlatform(sessionKey) {
  return ipc.invoke('controller.translateConfigCtr.getFyTypeByPlatform', {
    platform: TALKNOW_PLATFORM,
    sessionKey: sessionKey || '',
  });
}

/**
 * 保存指定平台的翻译类型配置
 * @param {string} sessionKey - 会话键（必填）
 * @param {number} fyType - 翻译类型值
 * @returns {Promise<Object>} 保存结果，包含 success 和可能的 error
 */
export async function saveFyTypeByPlatform(sessionKey, fyType) {
  if (!sessionKey) return { success: false, error: 'sessionKey is required' };
  return ipc.invoke('controller.translateConfigCtr.saveFyTypeByPlatform', {
    platform: TALKNOW_PLATFORM,
    sessionKey,
    fyType: normalizeFyType(fyType),  // 规范化后再保存
  });
}

/**
 * 调用普通翻译接口
 * @param {Object} params - 翻译参数
 * @param {string} params.sessionKey - 会话键
 * @param {string} params.content - 待翻译的内容
 * @param {number} params.fyType - 翻译类型
 * @param {string} [params.scene='send'] - 使用场景，默认为 'send'（发送）
 * @returns {Promise<string>} 翻译后的文本内容
 * @throws {Error} 翻译失败时抛出错误
 */
export async function invokeNormalTranslate({ sessionKey, content, fyType, scene = 'send' }) {
  const res = await ipc.invoke('controller.translateWorkCtr.normalTranslate', {
    platform: TALKNOW_PLATFORM,
    sessionKey,
    content,
    fyType: normalizeFyType(fyType),
    scene,
  });
  if (!res?.success) {
    throw new Error(res?.msg || '翻译失败');
  }
  return String(res?.data?.translatedContent || '').trim();
}

/**
 * 调用AI简单翻译接口
 * @param {Object} params - 翻译参数
 * @param {string} params.sessionKey - 会话键
 * @param {string} params.content - 待翻译的内容
 * @param {Array<string>} [params.history=[]] - 历史消息数组，用于上下文理解
 * @returns {Promise<string>} AI翻译后的文本内容
 * @throws {Error} AI翻译失败时抛出错误
 */
export async function invokeAiTranslateSimple({ sessionKey, content, history = [] }) {
  const res = await ipc.invoke('controller.translateWorkCtr.aiTranslateSimple', {
    platform: TALKNOW_PLATFORM,
    sessionKey,
    content,
    history,
  });
  if (!res?.success) {
    throw new Error(res?.msg || 'AI翻译失败');
  }
  const main = String(res?.data?.content || '').trim();
  return main;
}

/**
 * 调用AI润色和建议接口
 * 返回多个翻译建议供用户选择
 * @param {Object} params - 翻译参数
 * @param {string} params.sessionKey - 会话键
 * @param {string} params.content - 待翻译的内容
 * @param {Array<string>} [params.history=[]] - 历史消息数组
 * @param {number} [params.suggestionCount=3] - 建议数量，默认3条
 * @returns {Promise<Array<string>>} 翻译建议列表，包含多个可选的翻译结果
 * @throws {Error} AI润色失败时抛出错误
 */
export async function invokeAiTranslatePolishAndSuggest({ sessionKey, content, history = [], suggestionCount = 3 }) {
  const res = await ipc.invoke('controller.translateWorkCtr.aiTranslatePolishAndSuggest', {
    platform: TALKNOW_PLATFORM,
    sessionKey,
    content,
    history,
    suggestionCount,
    fyType: Chat365FyType.AI_POLISH,
  });
  if (!res?.success) {
    throw new Error(res?.msg || 'AI润色失败');
  }
  const suggestions = Array.isArray(res?.data?.suggestions) ? res.data.suggestions : [];
  const main = String(res?.data?.content || '').trim();
  // 合并建议和主翻译结果，过滤空值
  const candidateList = [...suggestions, main].filter((text) => typeof text === 'string' && text.trim());
  return candidateList.map((t) => t.trim());
}

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = () => reject(reader.error || new Error('读取图片失败'));
  reader.readAsDataURL(blob);
});

const getElectronIpcInvoke = () => {
  let electronFromRequire = null;
  try {
    electronFromRequire = window?.require?.('electron');
  } catch (_) {
    electronFromRequire = null;
  }
  const candidates = [
    ipc,
    Renderer?.ipcRenderer,
    window?.electronAPI?.ipcRenderer,
    window?.electron?.ipcRenderer,
    window?.ipcRenderer,
    electronFromRequire?.ipcRenderer,
  ];
  const matched = candidates.find((item) => typeof item?.invoke === 'function');
  return matched ? matched.invoke.bind(matched) : null;
};

const getElectronTranslateImage = () => {
  const candidates = [
    window?.electronAPI?.translateImage,
    window?.electron?.translateImage,
    Renderer?.translateImage,
  ];
  return candidates.find((fn) => typeof fn === 'function') || null;
};

const normalizeAccountInfoPayload = (res) => {
  const raw = res?.data ?? res;
  if (Array.isArray(raw)) return raw[0] || null;
  if (Array.isArray(raw?.records)) return raw.records[0] || null;
  if (Array.isArray(raw?.list)) return raw.list[0] || null;
  if (raw?.data && typeof raw.data === 'object') return normalizeAccountInfoPayload(raw.data);
  return raw && typeof raw === 'object' ? raw : null;
};

const toIpcSafeValue = (value, seen = new WeakSet()) => {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Blob || value instanceof File || value instanceof ArrayBuffer) return undefined;
  if (seen.has(value)) return undefined;
  seen.add(value);
  if (Array.isArray(value)) {
    return value
      .map((item) => toIpcSafeValue(item, seen))
      .filter((item) => item !== undefined);
  }
  const plain = {};
  Object.keys(value).forEach((key) => {
    const item = toIpcSafeValue(value[key], seen);
    if (item !== undefined && typeof item !== 'function' && typeof item !== 'symbol') {
      plain[key] = item;
    }
  });
  return plain;
};

const normalizeTranslateConfigForIpc = (config) => {
  const safeConfig = toIpcSafeValue(config) || {};
  return {
    sendSettings: safeConfig.sendSettings || {},
    receiveSettings: safeConfig.receiveSettings || {},
    uiState: safeConfig.uiState || {},
  };
};

const collectTranslatedTextCandidates = (value, candidates = [], seen = new Set()) => {
  if (value === null || value === undefined || seen.has(value)) return candidates;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return candidates;
    if ((text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'))) {
      try {
        collectTranslatedTextCandidates(JSON.parse(text), candidates, seen);
      } catch (_) {
        candidates.push(text);
      }
    } else {
      candidates.push(text);
    }
    return candidates;
  }
  if (typeof value !== 'object') return candidates;
  seen.add(value);

  const preferredKeys = [
    'translatedContent',
    'sumDst',
    'translatedText',
    'translation',
    'targetText',
    'target',
    'text',
    'result',
    'content',
  ];
  preferredKeys.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      collectTranslatedTextCandidates(value[key], candidates, seen);
    }
  });
  ['data', 'raw', 'resultData', 'payload'].forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      collectTranslatedTextCandidates(value[key], candidates, seen);
    }
  });
  return candidates;
};

export async function fetchTalknowAccountInfoForFeature() {
  const invoke = getElectronIpcInvoke();
  if (!invoke) return null;
  const controllerNames = [
    'controller.accountInfoCtr.getAccountInfo',
    'controller.accountInfoCtr.getCurrentAccountInfo',
    'controller.userCtr.getUserInfo',
  ];
  for (const controllerName of controllerNames) {
    try {
      const res = await invoke(controllerName, { platform: TALKNOW_PLATFORM });
      const account = normalizeAccountInfoPayload(res);
      if (account) return account;
    } catch (error) {
      console.warn(`[talknowTranslateConfig] ${controllerName} failed:`, error);
    }
  }
  return null;
}

export const extractTalknowImageTranslatedText = (res) => {
  const candidates = collectTranslatedTextCandidates(res);
  for (const item of candidates) {
    const text = String(item || '').trim();
    if (text && !/^data:image\//i.test(text)) return text;
  }
  return '';
};

export async function getTalknowImageDataUrlForTranslate(imageUrl) {
  const url = String(imageUrl || '').trim();
  if (!url) throw new Error('图片地址为空');
  if (/^data:image\//i.test(url)) return url;
  const response = await fetch(url, { credentials: 'include', cache: 'no-store' });
  if (!response.ok) throw new Error(`获取图片失败: ${response.status}`);
  return blobToDataUrl(await response.blob());
}

export async function getTalknowImageDataUrlForTranslateWithSession(imageUrl) {
  try {
    return await getTalknowImageDataUrlForTranslate(imageUrl);
  } catch (fetchError) {
    const invoke = getElectronIpcInvoke();
    if (!invoke) throw fetchError;
    const url = String(imageUrl || '').trim();
    const channels = ['session-image-to-data-url', 'session-media-to-data-url'];
    for (const channel of channels) {
      try {
        const res = await invoke(channel, { url, imageUrl: url, mediaUrl: url, src: url });
        const dataUrl = res?.dataUrl || res?.data?.dataUrl || res?.data || res;
        if (typeof dataUrl === 'string' && /^data:image\//i.test(dataUrl)) return dataUrl;
      } catch (error) {
        console.warn(`[talknowTranslateConfig] ${channel} failed:`, error);
      }
    }
    throw fetchError;
  }
}

export async function invokeTalknowImageTranslate(params = {}) {
  const invoke = getElectronIpcInvoke();
  const bridgeTranslateImage = getElectronTranslateImage();
  const safeTranslateConfig = normalizeTranslateConfigForIpc(params.translateConfigNew);
  const receiveSettings = safeTranslateConfig.receiveSettings || {};
  const from = params.from || params.fromLang || receiveSettings.rec_LanguageSource || 'auto';
  const target = params.target || params.toLang || params.targetLang || receiveSettings.rec_LanguageTarget || 'zh';
  const payload = {
    imageUrl: String(params.imageUrl || ''),
    imageData: String(params.imageData || ''),
    imagePath: String(params.imagePath || ''),
    messageId: String(params.messageId || ''),
    sessionKey: String(params.sessionKey || ''),
    translateConfigNew: safeTranslateConfig,
    platform: TALKNOW_PLATFORM,
    from,
    target,
    fromLang: from,
    toLang: target,
    targetLang: target,
  };
  const hasImagePayload = Boolean(payload.imageData || payload.imagePath || payload.imageUrl);

  let lastErrorMessage = '';

  if (invoke && hasImagePayload) {
    const channels = ['controller.translateWorkCtr.translateImage', 'translate-image'];
    for (const channel of channels) {
      try {
        const res = await invoke(channel, payload);
        if (res?.success === false) {
          lastErrorMessage = res?.msg || res?.message || lastErrorMessage;
          console.warn(`[talknowTranslateConfig] ${channel} failed:`, lastErrorMessage || res);
          continue;
        }
        const text = extractTalknowImageTranslatedText(res);
        if (text) return text;
        lastErrorMessage = '图片翻译无返回';
        console.warn(`[talknowTranslateConfig] ${channel} returned empty text:`, res);
      } catch (error) {
        lastErrorMessage = error?.message || lastErrorMessage;
        console.warn(`[talknowTranslateConfig] ${channel} error:`, error);
      }
    }
  }

  if (bridgeTranslateImage && hasImagePayload) {
    try {
      const res = await bridgeTranslateImage(payload);
      if (res?.success === false) {
        lastErrorMessage = res?.msg || res?.message || lastErrorMessage;
      } else {
        const text = extractTalknowImageTranslatedText(res);
        if (text) return text;
        lastErrorMessage = '图片翻译无返回';
      }
    } catch (error) {
      lastErrorMessage = error?.message || lastErrorMessage;
      console.warn('[talknowTranslateConfig] bridge translateImage error:', error);
    }
  }

  throw new Error(lastErrorMessage || '图片翻译能力未就绪');
}

export async function translateTalknowImageMessage({ imageUrl, messageId, sessionKey, translateConfigNew }) {
  const imageData = await getTalknowImageDataUrlForTranslateWithSession(imageUrl);
  return invokeTalknowImageTranslate({
    imageUrl,
    imageData,
    messageId,
    sessionKey,
    translateConfigNew,
  });
}

/**
 * 从配置对象同步数据到旧版表单对象
 * 将新版配置格式转换为旧版表单字段，保持向后兼容
 * @param {Object} form - 旧版表单对象（会被直接修改）
 * @param {Object} config - 新版配置对象
 */
export function syncLegacyFormFromConfig(form, config) {
  if (!form || !config) return;
  const send = config.sendSettings || {};      // 发送设置
  const receive = config.receiveSettings || {}; // 接收设置
  
  // 同步语言设置
  if (send.send_languageTarget) form.targetLanguage = send.send_languageTarget;
  if (send.send_languageSource) form.sourceLanguage = send.send_languageSource;
  
  // 同步中文消息处理和接收翻译设置
  form.sendMessageWithChinese = send.send_blockChinese !== true;
  form.receiveTranslate = receive.rec_auto_translate !== false;
  
  // 同步翻译类型
  if (config.uiState?.fyType != null) {
    form.fyType = normalizeFyType(config.uiState.fyType);
  }
}

/**
 * 根据翻译类型更新旧版表单的翻译开关状态
 * 将新版翻译类型映射到旧版表单的多个布尔字段
 * @param {Object} form - 旧版表单对象（会被直接修改）
 * @param {number} fyType - 翻译类型值
 */
export function applyFyTypeToLegacyForm(form, fyType) {
  const nextType = normalizeFyType(fyType);
  form.fyType = nextType;
  
  // 根据翻译类型设置表单开关状态
  switch (nextType) {
    case 0:  // 不翻译
    case 9:  // 不翻译（检查中文）
      form.translateToggle = false;   // 关闭翻译开关
      form.sendTranslate = false;     // 关闭发送翻译
      form.translatePreview = false;  // 关闭预览模式
      if (nextType === 9) form.sendMessageWithChinese = false;  // 类型9时禁止中文消息
      break;
    case 1:  // 普通翻译-直发
    case 5:  // AI翻译-直发
      form.translateToggle = true;    // 开启翻译开关
      form.sendTranslate = true;      // 开启发送翻译
      form.translatePreview = false;  // 关闭预览模式
      break;
    case 2:  // 普通翻译-预览
    case 7:  // AI翻译-预览
    case 6:  // AI翻译-润色
      form.translateToggle = true;    // 开启翻译开关
      form.sendTranslate = true;      // 开启发送翻译
      form.translatePreview = true;   // 开启预览模式
      break;
    default:
      break;
  }
}
