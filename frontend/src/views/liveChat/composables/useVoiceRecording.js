import { computed, ref } from 'vue';

export const useVoiceRecording = ({
  activeSession,
  headers,
  uploadUrl,
  handleUploadSuccess,
  onError,
  onWarning,
}) => {
  const isRecordingVoice = ref(false);
  const uploadingVoice = ref(false);
  const recordingSeconds = ref(0);
  const voiceChunks = [];

  let voiceRecorder = null;
  let voiceStream = null;
  let recordingTimer = null;

  const recordingDurationText = computed(() => {
    const minutes = Math.floor(recordingSeconds.value / 60);
    const seconds = recordingSeconds.value % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  });

  const stopVoiceStream = () => {
    if (recordingTimer) {
      clearInterval(recordingTimer);
      recordingTimer = null;
    }
    if (voiceStream) {
      voiceStream.getTracks().forEach((track) => track.stop());
      voiceStream = null;
    }
  };

  const uploadRecordedVoice = async (blob) => {
    const formData = new FormData();
    const file = new File([blob], `voice-${Date.now()}.webm`, { type: blob.type || 'audio/webm' });
    formData.append('file', file);
    uploadingVoice.value = true;
    try {
      const res = await fetch(uploadUrl.value, {
        method: 'POST',
        headers: headers.value,
        body: formData,
      });
      const data = await res.json();
      handleUploadSuccess(data, '2');
    } catch (error) {
      console.error('[ChatWindow] upload voice failed:', error);
      onError?.('语音上传失败');
    } finally {
      uploadingVoice.value = false;
    }
  };

  const startVoiceRecording = async () => {
    if (!activeSession.value?.user2Id) {
      onWarning?.('请先接入会话');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onWarning?.('当前环境不支持录音');
      return;
    }
    try {
      voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceChunks.length = 0;
      voiceRecorder = new MediaRecorder(voiceStream);
      voiceRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) voiceChunks.push(event.data);
      };
      voiceRecorder.onstop = () => {
        const blob = new Blob(voiceChunks, { type: voiceRecorder?.mimeType || 'audio/webm' });
        stopVoiceStream();
        voiceRecorder = null;
        isRecordingVoice.value = false;
        if (blob.size <= 0) {
          onWarning?.('未录到语音');
          return;
        }
        void uploadRecordedVoice(blob);
      };
      voiceRecorder.start();
      isRecordingVoice.value = true;
      recordingSeconds.value = 0;
      recordingTimer = setInterval(() => {
        recordingSeconds.value += 1;
      }, 1000);
    } catch (error) {
      console.error('[ChatWindow] start voice recording failed:', error);
      stopVoiceStream();
      isRecordingVoice.value = false;
      onWarning?.('无法访问麦克风');
    }
  };

  const stopVoiceRecording = () => {
    if (voiceRecorder && voiceRecorder.state !== 'inactive') {
      voiceRecorder.stop();
    } else {
      stopVoiceStream();
      isRecordingVoice.value = false;
    }
  };

  const toggleVoiceRecording = () => {
    if (uploadingVoice.value) return;
    if (isRecordingVoice.value) {
      stopVoiceRecording();
    } else {
      void startVoiceRecording();
    }
  };

  return {
    isRecordingVoice,
    uploadingVoice,
    recordingDurationText,
    stopVoiceRecording,
    toggleVoiceRecording,
  };
};
