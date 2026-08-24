import { reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { revokeMessage } from '@/api/box/imService';

export function useContextMenu({
  activeSession,
  idbUpsertMessage,
  isSelf,
} = {}) {
  const contextMenuVisible = ref(false);
  const contextMenuPosition = reactive({ top: 0, left: 0 });
  const contextMenuMsg = ref(null);

  const handleContextMenu = (e, msg) => {
    if (!isSelf(msg)) return;
    e.preventDefault();
    contextMenuVisible.value = true;
    contextMenuPosition.left = e.clientX;
    contextMenuPosition.top = e.clientY;
    contextMenuMsg.value = msg;
  };

  const closeContextMenu = () => {
    contextMenuVisible.value = false;
  };

  const handleRevoke = async () => {
    if (!contextMenuMsg.value || !contextMenuMsg.value.contextId) {
      ElMessage.warning('消息暂不支持撤回');
      return;
    }

    ElMessageBox.confirm(
      '撤回后，该消息将从所有人设备上删除 (注意，发送超过24小时的消息不可撤回)',
      '是否确定撤回消息？',
      {
        confirmButtonText: '确定撤回',
        cancelButtonText: '取消',
        type: 'warning',
        customClass: 'revoke-confirm-dialog',
        confirmButtonClass: 'revoke-confirm-btn',
        cancelButtonClass: 'revoke-cancel-btn',
      }
    ).then(async () => {
      try {
        await revokeMessage(contextMenuMsg.value.contextId);
        ElMessage.success('撤回成功');
        contextMenuMsg.value.messageStatus = 2;
        idbUpsertMessage(activeSession.value.id, contextMenuMsg.value);
        closeContextMenu();
      } catch (e) {
        // Keep original behavior: failed revoke does not show an extra toast.
      }
    }).catch(() => {
      closeContextMenu();
    });
  };

  return {
    closeContextMenu,
    contextMenuMsg,
    contextMenuPosition,
    contextMenuVisible,
    handleContextMenu,
    handleRevoke,
  };
}
