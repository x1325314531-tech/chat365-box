import { h } from 'vue';
import { ElMessage, ElNotification } from 'element-plus';
import { ipc } from '@/utils/ipcRenderer';
import { getChatFileName, getMaskedDownloadName } from '../utils/chatFileHelpers';

export function useChatFileDownload() {
  const downloadChatFileByLink = (msg, url) => {
    const link = document.createElement('a');
    link.href = url;
    link.download = getMaskedDownloadName(getChatFileName(msg));
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const openDownloadedFileFolder = async (filePath) => {
    if (!filePath || !ipc?.invoke) return;
    try {
      await ipc.invoke('open-downloaded-file-folder', { filePath });
    } catch (error) {
      console.warn('[ChatWindow] open downloaded file folder failed:', error);
    }
  };

  const showDownloadCompleteNotification = (filePath) => {
    let notification = null;
    notification = ElNotification({
      title: '文件下载完成',
      type: 'success',
      duration: 6000,
      message: h('div', { class: 'download-complete-notification' }, [
        h('div', { class: 'download-complete-desc' }, '已保存到“下载”文件夹'),
        filePath
          ? h(
            'button',
            {
              type: 'button',
              class: 'download-complete-open-btn',
              onClick: () => {
                openDownloadedFileFolder(filePath);
                notification?.close?.();
              },
            },
            '打开文件夹'
          )
          : null,
      ]),
    });
  };

  const downloadChatFile = async (msg) => {
    const url = String(msg?.content || msg?.url || '').trim();
    if (!url) {
      ElMessage.warning('文件地址为空');
      return;
    }
    const fileName = getChatFileName(msg);
    if (ipc?.invoke && /^https?:\/\//i.test(url)) {
      try {
        const res = await ipc.invoke('download-chat-file', { url, fileName });
        if (res?.success) {
          showDownloadCompleteNotification(res?.filePath);
          return;
        }
        console.warn('[ChatWindow] download-chat-file failed:', res?.error || res);
      } catch (error) {
        console.warn('[ChatWindow] download-chat-file error:', error);
      }
    }
    downloadChatFileByLink(msg, url);
    ElMessage.success('已开始下载');
  };

  return {
    downloadChatFile,
  };
}
