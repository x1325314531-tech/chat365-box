 <script setup>
import { onMounted, ref, watch } from 'vue';
import { ipc } from "@/utils/ipcRenderer";
import Notification from "@/utils/notification";
import { post, get } from "@/utils/request";
import { useI18n } from 'vue-i18n';
import { ChatLineRound, CopyDocument, Promotion, Edit, InfoFilled } from '@element-plus/icons-vue';
import MessageTip from '@/views/components/MessageTip.vue';
const messageTipRef = ref(null);
const { t } = useI18n();
const props = defineProps({
  chatId: {
    type: String,
    required: true
  },
  conversationId: {
    type: String,
    default: ''
  },
  platform: {
    type: String,
    default: ''
  },
  appUserId: {
    type: String,
    default: ''
  }
});
const emit = defineEmits(['close']);
const isLoading = ref(false);
const isGenerating = ref(false);
const personaList = ref([]);
const selectedPersonaId = ref('');
const targetLanguage = ref('en');
// 生成的話術列表
const suggestions = ref([]);
// 語言選項
const languageOptions = [
  { label: '英语', value: 'en' },
  { label: '中文', value: 'zh' },
  { label: '泰语', value: 'th' },
  { label: '越南语', value: 'vi' },
  { label: '印尼语', value: 'id' },
  { label: '西班牙语', value: 'es' },
  { label: '葡萄牙语', value: 'pt' }
];

const extractPersonaGuideSuggestions = (data) => {
  if (!data) return [];
  if (typeof data === 'string') return data.trim() ? [data.trim()] : [];
  if (Array.isArray(data)) {
    return data
      .map((item) => (typeof item === 'string' ? item : item?.content))
      .map((text) => String(text || '').trim())
      .filter(Boolean);
  }
  if (Array.isArray(data.replies) && data.replies.length > 0) {
    return data.replies
      .slice()
      .sort((a, b) => (Number(a?.seq) || 0) - (Number(b?.seq) || 0))
      .map((item) => String(item?.content || '').trim())
      .filter(Boolean);
  }
  if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
    return data.suggestions
      .map((item) => (typeof item === 'string' ? item : item?.content))
      .map((text) => String(text || '').trim())
      .filter(Boolean);
  }
  const content = String(data.content || '').trim();
  return content ? [content] : [];
};

// 获取人设列表 (不分页)
const fetchPersonaList = async () => {
  isLoading.value = true;
  try {
    const res = await get('/app/persona/list', { showError: false });
    if (res && res.code === 200) {
      personaList.value = res.data || [];
      // 默认选中第一个人设
      if (personaList.value.length > 0) {
        selectedPersonaId.value = personaList.value[0].personaId;
      }
    }
  } catch (err) {
    console.error('获取人设列表失败:', err);
    if (messageTipRef.value) {
      messageTipRef.value.show('获取人设列表失败', 'error');
    }
  } finally {
    isLoading.value = false;
  }
};
// 获取本端账号标识 (appUserId)
const getAppUserId = async () => {
  const fromWebview = String(props.appUserId || '').trim();
  if (fromWebview) return fromWebview;

  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    const accountId = userInfo.accountId;
    const res = await ipc.invoke('controller.window.getSessions', {
      platform: props.platform,
      accountId
    });
    if (res?.status && Array.isArray(res?.data)) {
      const activeCard = res.data.find(card => String(card.active_status) === 'true');
      return activeCard?.phone_number || activeCard?.cardId || '';
    }
  } catch (err) {
    console.error('获取 activeCard 账号失败:', err);
  }
  return '';
};
// 获取人设话术指引
const handleGetPersonaGuide = async () => {
  if (!selectedPersonaId.value) {
    Notification.message({ message: '请先选择一个人设', type: 'warning' });
    return;
  }
  
  isGenerating.value = true;
  suggestions.value = [];
  
  try {
    // 1. 获取会话历史记录（最近10条）
    const historyRes = await ipc.invoke('controller.window.getChatHistory', {
      chatId: String(props.chatId || '').trim(),
      count: 10
    });
    const rawHistory = Array.isArray(historyRes?.data)
      ? historyRes.data
      : (Array.isArray(historyRes) ? historyRes : []);
      
    const formattedHistory = rawHistory.map(item => ({
      type: item.type === 'assistant' ? 'assistant' : 'user',
      content: item.content || ''
    })).filter(item => item.content);
    // 2. 获取本端群控手机号/账号 ID
    const appUserId = await getAppUserId();
    // 3. 构造请求参数
    const params = {
      appId: props.platform || 'WhatsApp',
      appUserId: appUserId || 'default_user',
      appSessionId: props.conversationId || 'default_session',
      personaId: selectedPersonaId.value,
      targetLanguage: targetLanguage.value,
      history: formattedHistory
    };
    // 4. 发送话术生成请求
    const res = await post('/app/agentChat/personaGuide', params, { showError: false });
    if (res && res.code === 200) {
      if (res.data) {
        const nextSuggestions = extractPersonaGuideSuggestions(res.data);
        if (nextSuggestions.length > 0) {
          suggestions.value = nextSuggestions;
        } else {
          suggestions.value = [];
          if (messageTipRef.value) {
            messageTipRef.value.show('未返回有效的话术指引内容', 'warning');
          }
        }
      }
    } else {
      if (messageTipRef.value) {
        messageTipRef.value.show(res?.msg || '获取话术指引失败', 'error');
      }
    }
  } catch (err) {
    console.error('获取人设话术指引失败:', err);
    if (messageTipRef.value) {
      messageTipRef.value.show(`获取指引失败: ${err.message || String(err)}`, 'error');
    }
  } finally {
    isGenerating.value = false;
  }
};
// 一键复制
const handleCopy = (text) => {
  if (!text) return;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => {
      Notification.message({ message: '已复制到剪贴板', type: 'success' });
    }).catch(err => {
      console.error('Failed to copy text: ', err);
      Notification.message({ message: '复制失败，请手动选择复制', type: 'error' });
    });
  } else {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    document.body.appendChild(textArea);
    textArea.select();
    try {
      document.execCommand('copy');
      Notification.message({ message: '已复制到剪贴板', type: 'success' });
    } catch (_) {
      Notification.message({ message: '复制失败', type: 'error' });
    }
    document.body.removeChild(textArea);
  }
};
// 填入输入框
const handleApplyToDraft = async (text) => {
  if (!text) return;
  const result = await ipc.invoke('controller.window.sendToWv', {
    chatId: props.chatId,
    channel: 'apply-polish-to-draft',
    args: [text]
  });
  if (messageTipRef.value) {
    messageTipRef.value.show(
      result?.status ? '已成功填入输入框' : '填入失败，请确保聊天窗口正常载入',
      result?.status ? 'success' : 'error'
    );
  }
};
// 一键直接发送
const handleSendImmediate = async (text) => {
  if (!text) return;
  const result = await ipc.invoke('controller.window.sendToWv', {
    chatId: props.chatId,
    channel: 'send-polished-message',
    args: [text]
  });
  if (messageTipRef.value) {
    messageTipRef.value.show(
      result?.status ? '话术发送成功' : '发送失败，请检查连接或会话状态',
      result?.status ? 'success' : 'error'
    );
  }
};
onMounted(() => {
  fetchPersonaList();
});
watch(() => props.chatId, () => {
  suggestions.value = [];
});
</script>
<template>
  <div class="script-guide-panel">
    <div class="panel-header">
      <div class="panel-title">
        <span class="star-sparkle">✦</span>
        <span>人设话术指引</span>
        <span class="platform-badge" v-if="platform">{{ platform }}</span>
      </div>
      <button class="panel-close" type="button" @click="emit('close')">&times;</button>
    </div>
    <!-- 局部提示 -->
    <MessageTip ref="messageTipRef" top="60px" />
    <div class="panel-body">
      <div class="config-section" v-loading="isLoading" element-loading-text="加载人设列表中...">
        <!-- 人设选择 -->
        <div class="config-row">
          <div class="field-label">选择人设</div>
          <el-select
            v-model="selectedPersonaId"
            placeholder="请选择对应人设"
            class="custom-select"
            size="default"
          >
            <el-option
              v-for="item in personaList"
              :key="item.personaId"
              :label="item.personaName || item.name || item.displayName || item.personaId"
              :value="item.personaId"
            >
              <div class="persona-option-item">
                <el-icon class="option-icon"><ChatLineRound /></el-icon>
                <span>{{ item.personaName || item.name || item.displayName || item.personaId }}</span>
              </div>
            </el-option>
          </el-select>
        </div>
        <!-- 目标语言 -->
        <div class="config-row">
          <div class="field-label">输出语言</div>
          <el-radio-group v-model="targetLanguage" class="custom-radio-group">
            <el-radio-button
              v-for="lang in languageOptions"
              :key="lang.value"
              :label="lang.value"
              :value="lang.value"
            >
              {{ lang.label }}
            </el-radio-button>
          </el-radio-group>
        </div>
        <!-- 生成动作 -->
        <div class="action-btn-row">
          <el-button
            type="primary"
            class="generate-btn"
            :loading="isGenerating"
            @click="handleGetPersonaGuide"
          >
            {{ isGenerating ? '正在精准匹配话术...' : '分析上下文并获取指引' }}
          </el-button>
        </div>
      </div>
      <!-- 结果展示区域 -->
      <div class="result-section">
        <div class="section-title">
          <span>推荐回复话术</span>
          <span class="tip-subtext" v-if="suggestions.length > 0">已根据当前会话历史和人设定制</span>
        </div>
        <div v-if="isGenerating" class="generating-skeleton">
          <div class="skeleton-line pulse-1"></div>
          <div class="skeleton-line pulse-2"></div>
          <div class="skeleton-line pulse-3"></div>
        </div>
        <el-scrollbar v-else class="result-scrollbar">
          <div class="suggestions-list" v-if="suggestions.length > 0">
            <div
              v-for="(text, index) in suggestions"
              :key="index"
              class="suggestion-card"
            >
              <div class="suggestion-header">
                <span class="card-badge">方案 {{ index + 1 }}</span>
              </div>
              <div class="suggestion-text">{{ text }}</div>
              
              <div class="suggestion-actions">
                <el-tooltip content="复制到剪贴板" placement="top" :show-after="300">
                  <el-button
                    circle
                    size="small"
                    type="info"
                    :icon="CopyDocument"
                    @click="handleCopy(text)"
                  />
                </el-tooltip>
                <el-tooltip content="填入对话框" placement="top" :show-after="300">
                  <el-button
                    circle
                    size="small"
                    type="warning"
                    :icon="Edit"
                    @click="handleApplyToDraft(text)"
                  />
                </el-tooltip>
                <el-tooltip content="一键直接发送" placement="top" :show-after="300">
                  <el-button
                    circle
                    size="small"
                    type="success"
                    :icon="Promotion"
                    @click="handleSendImmediate(text)"
                  />
                </el-tooltip>
              </div>
            </div>
          </div>
          
          <div v-else class="empty-guide-state">
            <el-icon class="empty-icon"><InfoFilled /></el-icon>
            <p class="empty-text">选择人设并点击上方按钮获取专属话术指引</p>
          </div>
        </el-scrollbar>
      </div>
    </div>
  </div>
</template>
<style scoped>
.script-guide-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  background: #ffffff;
  color: #2c3e50;
  box-sizing: border-box;
}
/* Header */
.panel-header {
  padding: 14px 18px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid #f1f2f6;
  background: #ffffff;
}
.panel-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 600;
  color: #1a202c;
}
.star-sparkle {
  color: #f97316;
  font-size: 16px;
  animation: sparkle-anim 2s infinite ease-in-out;
}
@keyframes sparkle-anim {
  0%, 100% { opacity: 0.6; transform: scale(1); }
  50% { opacity: 1; transform: scale(1.2); }
}
.platform-badge {
  font-size: 10px;
  background: #ffedd5;
  color: #ea580c;
  padding: 1px 6px;
  border-radius: 4px;
  font-weight: 500;
}
.panel-close {
  border: none;
  background: transparent;
  font-size: 22px;
  color: #a0aec0;
  cursor: pointer;
  padding: 0 4px;
  line-height: 1;
  transition: all 0.2s ease;
}
.panel-close:hover {
  color: #4a5568;
  transform: rotate(90deg);
}
/* Body */
.panel-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: #f8fafc;
}
/* Config Section */
.config-section {
  background: #ffffff;
  padding: 16px 18px;
  border-bottom: 1px solid #e2e8f0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.config-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.field-label {
  font-size: 12px;
  font-weight: 600;
  color: #718096;
}
.custom-select {
  width: 100%;
}
.persona-option-item {
  display: flex;
  align-items: center;
  gap: 8px;
}
.option-icon {
  color: #f97316;
}
.custom-radio-group {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.custom-radio-group :deep(.el-radio-button__inner) {
  padding: 5px 10px;
  font-size: 11px;
  border-radius: 4px !important;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #4a5568;
  margin-right: 4px;
  margin-bottom: 4px;
  box-shadow: none !important;
}
.custom-radio-group :deep(.el-radio-button__orig-radio:checked + .el-radio-button__inner) {
  background: #ea580c;
  border-color: #ea580c;
  color: #ffffff;
}
.action-btn-row {
  margin-top: 4px;
}
.generate-btn {
  width: 100%;
  height: 38px;
  background: linear-gradient(135deg, #f97316 0%, #fbbf24 100%) !important;
  border: none !important;
  color: #ffffff !important;
  font-weight: 600;
  border-radius: 6px;
  box-shadow: 0 4px 12px rgba(249, 115, 22, 0.2);
  transition: all 0.3s ease;
}
.generate-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 16px rgba(249, 115, 22, 0.35);
}
.generate-btn:active {
  transform: translateY(0);
}
/* Result Section */
.result-section {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 16px 18px;
}
.result-section .section-title {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: 12px;
  font-size: 14px;
  font-weight: 600;
  color: #2d3748;
}
.tip-subtext {
  font-size: 11px;
  color: #718096;
  font-weight: 400;
}
.result-scrollbar {
  flex: 1;
  min-height: 0;
}
/* Loading Skeleton */
.generating-skeleton {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 0;
}
.skeleton-line {
  height: 16px;
  background: #e2e8f0;
  border-radius: 4px;
}
.pulse-1 { width: 90%; animation: pulse-anim 1.5s infinite ease-in-out; }
.pulse-2 { width: 75%; animation: pulse-anim 1.5s infinite ease-in-out 0.2s; }
.pulse-3 { width: 85%; animation: pulse-anim 1.5s infinite ease-in-out 0.4s; }
@keyframes pulse-anim {
  0%, 100% { opacity: 0.6; }
  50% { opacity: 1; }
}
/* Suggestions List */
.suggestions-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-bottom: 16px;
}
.suggestion-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 12px 14px;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.02);
  transition: all 0.2s ease;
  position: relative;
}
.suggestion-card:hover {
  transform: translateY(-1px);
  border-color: #fed7aa;
  box-shadow: 0 4px 12px rgba(249, 115, 22, 0.08);
}
.suggestion-header {
  display: flex;
  margin-bottom: 8px;
}
.card-badge {
  font-size: 9px;
  background: #ffedd5;
  color: #ea580c;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 600;
}
.suggestion-text {
  font-size: 13px;
  line-height: 1.5;
  color: #2d3748;
  white-space: pre-wrap;
  word-break: break-word;
  margin-bottom: 12px;
}
.suggestion-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  border-top: 1px solid #f1f2f6;
  padding-top: 8px;
}
/* Empty State */
.empty-guide-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 0;
  color: #a0aec0;
  text-align: center;
}
.empty-icon {
  font-size: 28px;
  margin-bottom: 8px;
  color: #cbd5e0;
}
.empty-text {
  font-size: 12px;
  max-width: 200px;
  line-height: 1.4;
}
</style>
