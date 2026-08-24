import { ElMessage } from 'element-plus';
import {
  Chat365FyType,
  normalizeFyType,
  fetchTranslateConfigNew,
  fetchFyTypeByPlatform,
  saveFyTypeByPlatform,
  invokeNormalTranslate,
  invokeAiTranslateSimple,
  invokeAiTranslatePolishAndSuggest,
  syncLegacyFormFromConfig,
  applyFyTypeToLegacyForm,
} from '../utils/talknowTranslateConfig';

export function useTalknowTranslation({
  activeSession,
  aiPolishOptions,
  aiPolishSelectedIndex,
  aiPolishShowZh,
  aiPolishVisible,
  aiPolishZhLines,
  buildHistory,
  currentTranslateSessionKey,
  drawerTranslateSettingTarget,
  hasChinese,
  isTranslateSkippableText,
  messageText,
  normalPreviewSourceText,
  normalPreviewText,
  normalPreviewVisible,
  previewTranslatedText,
  resetPendingTranslation,
  sendText,
  translateConfigNew,
  translateDrawerNonce,
  translateSettingForm,
  translatingInput,
  translationDrawerVisible,
} = {}) {
  const deriveFyTypeFromLegacySettings = (settings = {}) => {
    if (settings.fyType != null) return normalizeFyType(settings.fyType);
    if (!settings.translateToggle || !settings.sendTranslate) return Chat365FyType.NONE_CHECK_CN;
    if (settings.translatePreview) return Chat365FyType.NORMAL_PREVIEW;
    return Chat365FyType.NORMAL_DIRECT;
  };

  const resetTranslatePanels = () => {
    normalPreviewVisible.value = false;
    normalPreviewText.value = '';
    normalPreviewSourceText.value = '';
    previewTranslatedText.value = '';
    aiPolishVisible.value = false;
    aiPolishOptions.value = [];
    aiPolishSelectedIndex.value = 0;
    aiPolishShowZh.value = false;
    aiPolishZhLines.value = [];
  };

  const getSendBlockChinese = () => {
    const cfg = translateConfigNew.value;
    if (cfg?.sendSettings && cfg.sendSettings.send_blockChinese != null) {
      return cfg.sendSettings.send_blockChinese === true;
    }
    return !translateSettingForm.sendMessageWithChinese;
  };

  const validateTranslatedBeforeSend = (text) => {
    if (getSendBlockChinese() && hasChinese(text)) {
      ElMessage.warning('翻译结果有中文，禁止发送！请到翻译设置中取消「禁止发送中文」。');
      return false;
    }
    return true;
  };

  const buildTalknowHistory = (limit = 3) => buildHistory(limit);

  const reloadTalknowTranslateConfig = async () => {
    const sessionKey = currentTranslateSessionKey.value;
    try {
      const fyRes = await fetchFyTypeByPlatform(sessionKey);
      if (fyRes?.success && fyRes.fyType != null) {
        applyFyTypeToLegacyForm(translateSettingForm, fyRes.fyType);
      }
      const cfg = await fetchTranslateConfigNew(sessionKey);
      if (cfg && typeof cfg === 'object') {
        translateConfigNew.value = cfg;
        syncLegacyFormFromConfig(translateSettingForm, cfg);
        applyFyTypeToLegacyForm(translateSettingForm, translateSettingForm.fyType);
      }
    } catch (error) {
      console.error('reloadTalknowTranslateConfig failed:', error);
    }
  };

  const openTranslationDrawer = (target = 'send') => {
    drawerTranslateSettingTarget.value = target === 'receive' ? 'receive' : 'send';
    translateDrawerNonce.value += 1;
    translationDrawerVisible.value = true;
  };

  const persistTranslateSettingCache = (sessionId) => {
    if (!sessionId) return;
    try {
      localStorage.setItem(`imService:translateSetting:${String(sessionId || '')}`, JSON.stringify(translateSettingForm));
    } catch (e) {
      console.error('保存翻译配置失败:', e);
    }
  };

  const saveTranslateConfig = () => {
    if (activeSession.value && activeSession.value.id) {
      persistTranslateSettingCache(activeSession.value.id);
    }
  };

  const handleFyTypeChange = async (fyType) => {
    const nextType = normalizeFyType(fyType);
    applyFyTypeToLegacyForm(translateSettingForm, nextType);
    resetPendingTranslation();
    resetTranslatePanels();

    const sessionKey = currentTranslateSessionKey.value;
    if (sessionKey) {
      try {
        const saveRes = await saveFyTypeByPlatform(sessionKey, nextType);
        if (saveRes?.config) {
          translateConfigNew.value = saveRes.config;
          syncLegacyFormFromConfig(translateSettingForm, saveRes.config);
        } else {
          await reloadTalknowTranslateConfig();
        }
      } catch (error) {
        console.error('saveFyTypeByPlatform failed:', error);
      }
    }
    saveTranslateConfig();
    void refreshTranslatePanelsForInput();
  };

  const handleFyTypeGearClick = (mode) => {
    openTranslationDrawer(mode === Chat365FyType.NONE_CHECK_CN ? 'receive' : 'send');
  };

  const fetchAiPolishZhOne = async (index) => {
    const sessionKey = currentTranslateSessionKey.value;
    const text = String(aiPolishOptions.value[index] || '').trim();
    if (!text || !sessionKey) return;
    const lines = [...aiPolishZhLines.value];
    lines[index] = { status: 'loading' };
    aiPolishZhLines.value = lines;
    try {
      const zh = await invokeNormalTranslate({
        sessionKey,
        content: text,
        fyType: Chat365FyType.AI_POLISH,
        scene: 'receive',
      });
      const next = [...aiPolishZhLines.value];
      next[index] = zh ? { status: 'ok', text: zh } : { status: 'error', msg: '翻译失败' };
      aiPolishZhLines.value = next;
    } catch (error) {
      const next = [...aiPolishZhLines.value];
      next[index] = { status: 'error', msg: error?.message || '翻译失败' };
      aiPolishZhLines.value = next;
    }
  };

  const syncAiPolishZhLines = async () => {
    if (!aiPolishShowZh.value || !aiPolishOptions.value.length) return;
    aiPolishZhLines.value = aiPolishOptions.value.map(() => ({ status: 'loading' }));
    await Promise.all(aiPolishOptions.value.map((_, index) => fetchAiPolishZhOne(index)));
  };

  const refreshTranslatePanelsForInput = async () => {
    const content = (messageText.value || '').trim();
    const fyType = normalizeFyType(translateSettingForm.fyType);
    const sessionKey = currentTranslateSessionKey.value;

    if (!content || !sessionKey || fyType === Chat365FyType.NONE || fyType === Chat365FyType.NONE_CHECK_CN) {
      resetTranslatePanels();
      return;
    }

    if (isTranslateSkippableText(content)) {
      resetTranslatePanels();
      return;
    }

    if (fyType === Chat365FyType.NORMAL_PREVIEW || fyType === Chat365FyType.AI_PREVIEW) {
      aiPolishVisible.value = false;
      translatingInput.value = true;
      try {
        const translated = fyType === Chat365FyType.AI_PREVIEW
          ? await invokeAiTranslateSimple({
            sessionKey,
            content,
            history: buildTalknowHistory(3),
          })
          : await invokeNormalTranslate({
            sessionKey,
            content,
            fyType,
          });
        normalPreviewText.value = translated;
        normalPreviewSourceText.value = content;
        previewTranslatedText.value = translated;
        normalPreviewVisible.value = !!translated;
      } catch (error) {
        ElMessage.warning(error?.message || '翻译失败');
        normalPreviewVisible.value = false;
      } finally {
        translatingInput.value = false;
      }
      return;
    }

    if (fyType === Chat365FyType.AI_POLISH) {
      normalPreviewVisible.value = false;
      translatingInput.value = true;
      try {
        const options = await invokeAiTranslatePolishAndSuggest({
          sessionKey,
          content,
          history: buildTalknowHistory(3),
          suggestionCount: 3,
        });
        aiPolishOptions.value = options;
        aiPolishSelectedIndex.value = Math.max(0, options.length - 1);
        aiPolishVisible.value = options.length > 0;
        if (aiPolishShowZh.value) {
          void syncAiPolishZhLines();
        }
      } catch (error) {
        ElMessage.warning(error?.message || 'AI润色失败');
        aiPolishVisible.value = false;
      } finally {
        translatingInput.value = false;
      }
    }
  };

  const sendTranslatedText = (translatedText, originalText = '') => {
    const text = String(translatedText || '').trim();
    if (!text || !validateTranslatedBeforeSend(text)) return;
    const origin = String(originalText || messageText.value || '').trim();
    sendText(text, '0', {
      originalContent: origin || text,
      translatedContent: text,
    });
    messageText.value = '';
    resetPendingTranslation();
    resetTranslatePanels();
  };

  const sendFromNormalPreviewPanel = () => {
    sendTranslatedText(normalPreviewText.value, messageText.value);
  };

  const sendFromAiPolishPanel = (index) => {
    const idx = Number.isFinite(Number(index)) ? Number(index) : aiPolishSelectedIndex.value;
    const text = String(aiPolishOptions.value[idx] || '').trim();
    sendTranslatedText(text, messageText.value);
  };

  const handleAiPolishShowZhChange = async (next) => {
    aiPolishShowZh.value = !!next;
    if (aiPolishShowZh.value) {
      await syncAiPolishZhLines();
    } else {
      aiPolishZhLines.value = [];
    }
  };

  const closeNormalPreviewPanel = () => {
    normalPreviewVisible.value = false;
    normalPreviewText.value = '';
    normalPreviewSourceText.value = '';
  };

  const closeAiPolishPanel = () => {
    aiPolishVisible.value = false;
    aiPolishOptions.value = [];
  };

  const retryAiPolishZhLine = (index) => {
    void fetchAiPolishZhOne(Number(index));
  };

  const onTranslateConfigUpdated = () => {
    void reloadTalknowTranslateConfig();
  };

  const loadTranslateSettingCache = (sessionId) => {
    if (!sessionId) return;
    try {
      const raw = localStorage.getItem(`imService:translateSetting:${String(sessionId || '')}`);
      if (!raw) {
        applyFyTypeToLegacyForm(translateSettingForm, Chat365FyType.NORMAL_DIRECT);
        return;
      }
      const parsed = JSON.parse(raw) || {};
      Object.assign(translateSettingForm, parsed);
      applyFyTypeToLegacyForm(translateSettingForm, deriveFyTypeFromLegacySettings(parsed));
    } catch (e) {
      console.error('加载翻译配置失败:', e);
    }
  };

  return {
    closeAiPolishPanel,
    closeNormalPreviewPanel,
    getSendBlockChinese,
    handleAiPolishShowZhChange,
    handleFyTypeChange,
    handleFyTypeGearClick,
    loadTranslateSettingCache,
    onTranslateConfigUpdated,
    openTranslationDrawer,
    persistTranslateSettingCache,
    refreshTranslatePanelsForInput,
    reloadTalknowTranslateConfig,
    resetTranslatePanels,
    retryAiPolishZhLine,
    sendFromAiPolishPanel,
    sendFromNormalPreviewPanel,
    validateTranslatedBeforeSend,
    buildTalknowHistory,
  };
}
