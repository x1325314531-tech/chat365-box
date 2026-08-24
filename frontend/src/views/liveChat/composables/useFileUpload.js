import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import { allowUpload, disallowUpload, canUpload } from '@/api/box/imService';
import { getToken } from '@/utils/auth';

export function useFileUpload({
  activeSession,
  fileSwitch,
  sendMessage,
} = {}) {
  const uploadUrl = import.meta.env.VITE_BASE_API + '/app/upload';
  const headers = { 'box-token': getToken() };
  const uploadingImage = ref(false);
  // 按插件记录已经见过的会话。首次加载只建立基线；后续新增会话自动开启文件上传权限。
  const knownSessionIdsByPlugin = new Map();
  const enablingUploadSessionIds = new Set();

  const enableUploadForNewSessions = async (pluginKey, sessionList = []) => {
    const key = String(pluginKey || 'default');
    const nextIds = new Set(
      (Array.isArray(sessionList) ? sessionList : [])
        .map((session) => String(session?.id || '').trim())
        .filter(Boolean)
    );
    const knownIds = knownSessionIdsByPlugin.get(key);

    if (!knownIds) {
      knownSessionIdsByPlugin.set(key, nextIds);
      return;
    }

    const newIds = [...nextIds].filter(
      (sessionId) => !knownIds.has(sessionId) && !enablingUploadSessionIds.has(sessionId)
    );
    knownSessionIdsByPlugin.set(key, nextIds);

    await Promise.all(newIds.map(async (sessionId) => {
      enablingUploadSessionIds.add(sessionId);
      try {
        await allowUpload(sessionId);
        if (String(activeSession.value?.id || '') === sessionId) {
          fileSwitch.value = true;
        }
      } catch (error) {
        console.error('新会话默认开启上传权限失败:', sessionId, error);
        knownSessionIdsByPlugin.get(key)?.delete(sessionId);
      } finally {
        enablingUploadSessionIds.delete(sessionId);
      }
    }));
  };

  const handlenfileSwitch = async (val) => {
    if (!activeSession.value) return;
    try {
      if (val) {
        await allowUpload(activeSession.value.id);
        ElMessage.success('已允许客户端上传文件');
      } else {
        await disallowUpload(activeSession.value.id);
        ElMessage.success('已禁用客户端上传文件');
      }
    } catch (e) {
      ElMessage.error('操作失败');
      fileSwitch.value = !val;
    }
  };

  const handlenfileSwitchRefresh = async (session) => {
    if (!session || !session.id) return;
    const sessionId = String(session.id);
    try {
      const res = await canUpload(session.id);
      if (String(activeSession.value?.id || '') !== sessionId) return;
      const value = res?.data;
      fileSwitch.value = !(
        value === false ||
        value === 0 ||
        String(value).trim().toLowerCase() === 'false' ||
        String(value).trim() === '0'
      );
    } catch (e) {
      console.error('获取上传权限失败:', e);
      if (String(activeSession.value?.id || '') === sessionId) {
        fileSwitch.value = true;
      }
    }
  };

  const handleUploadStart = (type) => {
    if (type === '1') uploadingImage.value = true;
  };

  const handleUploadSuccess = (res, type, options = {}) => {
    if (type === '1') uploadingImage.value = false;
    if (res.code === 200) {
      const url = res.data?.cdnUrl || res.data;
      sendMessage(url, type, options);
    } else {
      ElMessage.error('上传失败: ' + (res.msg || '未知错误'));
    }
  };

  const handleUploadError = (type) => {
    if (type === '1') uploadingImage.value = false;
    ElMessage.error('上传出错，请检查网络');
  };

  return {
    enableUploadForNewSessions,
    handlenfileSwitch,
    handlenfileSwitchRefresh,
    handleUploadError,
    handleUploadStart,
    handleUploadSuccess,
    headers,
    uploadingImage,
    uploadUrl,
  };
}
