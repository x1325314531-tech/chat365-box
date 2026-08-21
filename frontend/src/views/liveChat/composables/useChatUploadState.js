import { ref } from 'vue';

export function useChatUploadState({
  handleUploadError,
  handleUploadStart,
  handleUploadSuccess,
}) {
  const uploadingVideo = ref(false);
  const uploadingFile = ref(false);
  const pendingUploadFileName = ref('');

  const handleVideoUploadStart = () => {
    uploadingVideo.value = true;
    return handleUploadStart('4');
  };

  const handleVideoUploadSuccess = (res) => {
    uploadingVideo.value = false;
    handleUploadSuccess(res, '4');
  };

  const handleVideoUploadError = () => {
    uploadingVideo.value = false;
    handleUploadError('4');
  };

  const handleFileUploadStart = (file) => {
    uploadingFile.value = true;
    pendingUploadFileName.value = file?.name || '';
    return handleUploadStart('6');
  };

  const handleFileUploadSuccess = (res) => {
    uploadingFile.value = false;
    handleUploadSuccess(res, '6', { fileName: pendingUploadFileName.value });
    pendingUploadFileName.value = '';
  };

  const handleFileUploadError = () => {
    uploadingFile.value = false;
    pendingUploadFileName.value = '';
    handleUploadError('6');
  };

  return {
    handleFileUploadError,
    handleFileUploadStart,
    handleFileUploadSuccess,
    handleVideoUploadError,
    handleVideoUploadStart,
    handleVideoUploadSuccess,
    uploadingFile,
    uploadingVideo,
  };
}
