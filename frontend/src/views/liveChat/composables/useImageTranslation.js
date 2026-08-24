import { ElMessage } from 'element-plus';
import {
  fetchTalknowAccountInfoForFeature,
  translateTalknowImageMessage,
} from '../utils/talknowTranslateConfig';

const getImageTranslateKey = (msg) => String(
  msg?.id ||
  msg?.messageId ||
  msg?.contextId ||
  msg?.tempId ||
  `${msg?.createTime || ''}:${msg?.content || ''}`
);

export function useImageTranslation({
  currentTranslateSessionKey,
  imageTranslationMap,
  translateConfigNew,
} = {}) {
  const getImageTranslationState = (msg) => {
    const key = getImageTranslateKey(msg);
    return imageTranslationMap.value[key] || { status: 'idle', text: '', msg: '' };
  };

  const setImageTranslationState = (msg, state) => {
    const key = getImageTranslateKey(msg);
    imageTranslationMap.value = {
      ...imageTranslationMap.value,
      [key]: {
        ...getImageTranslationState(msg),
        ...state,
      },
    };
  };

  const getImageTranslateConfigSnapshot = () => {
    const config = translateConfigNew.value || {};
    return {
      receiveSettings: { ...(config.receiveSettings || {}) },
      sendSettings: { ...(config.sendSettings || {}) },
      uiState: { ...(config.uiState || {}) },
    };
  };

  const handleTranslateImageMessage = async (msg) => {
    if (!msg || String(msg.messageType) !== '1') return;
    const imageUrl = String(msg.content || '').trim();
    if (!imageUrl) {
      ElMessage.warning('图片地址为空');
      return;
    }
    const currentState = getImageTranslationState(msg);
    if (currentState.status === 'loading') return;

    try {
      const account = await fetchTalknowAccountInfoForFeature();
      if (account && Number(account.imageTranslated) === 0) {
        ElMessage.warning('无图片翻译权限，请联系管理员开启');
        return;
      }
    } catch (error) {
      console.warn('[imService] check image translate permission failed:', error);
    }

    setImageTranslationState(msg, { status: 'loading', text: '', msg: '' });
    try {
      const translatedText = await translateTalknowImageMessage({
        imageUrl,
        messageId: getImageTranslateKey(msg),
        sessionKey: currentTranslateSessionKey.value,
        translateConfigNew: getImageTranslateConfigSnapshot(),
      });
      if (!translatedText) throw new Error('图片翻译无返回');
      setImageTranslationState(msg, { status: 'success', text: translatedText, msg: '' });
    } catch (error) {
      const message = error?.message || '图片翻译失败';
      console.error('[imService] image translate failed:', error);
      setImageTranslationState(msg, { status: 'error', text: '', msg: message });
      ElMessage.error(message);
    }
  };

  return {
    getImageTranslationState,
    handleTranslateImageMessage,
  };
}
