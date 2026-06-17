<template>
  <div class="browser-translate-global translate-config">
    <div class="config-scroll-area">
      <div class="config-section">
        <div class="section-header">
          <span class="section-title">翻译设置</span>
        </div>
        <div class="section-content translate-settings-body">
          <div class="form-col">
            <div class="form-label">输入框的翻译语言</div>
            <el-select v-model="form.inputSettings.languageTarget" placeholder="英语">
              <el-option v-for="lang in languageList" :key="lang.code" :label="lang.displayName" :value="lang.code" />
            </el-select>
          </div>

          <div class="form-col">
            <div class="form-label">页面文字的翻译语言</div>
            <el-select v-model="form.displaySettings.languageTarget" placeholder="简体中文">
              <el-option v-for="lang in languageList" :key="lang.code" :label="lang.displayName" :value="lang.code" />
            </el-select>
          </div>
        </div>
      </div>

      <div class="config-section">
        <div class="section-header">
          <span class="section-title">功能开关</span>
        </div>
        <div class="section-content">
          <div class="form-item">
            <div class="form-item-left">
              <div class="form-label">启用输入框翻译</div>
              <div class="form-desc">页面输入框显示翻译按钮</div>
            </div>
            <el-switch
              v-model="form.featureToggles.enableInputTranslate"
              style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf"
            />
          </div>

          <div class="form-item">
            <div class="form-item-left">
              <div class="form-label">启用悬停翻译</div>
              <div class="form-desc">鼠标移动到文本上时自动翻译</div>
            </div>
            <el-switch
              v-model="form.featureToggles.enableTextTranslate"
              style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf"
            />
          </div>

          <div class="form-item">
            <div class="form-item-left">
              <div class="form-label">启用图片翻译</div>
              <div class="form-desc">鼠标移动到图片上显示翻译按钮</div>
            </div>
            <el-switch
              v-model="form.featureToggles.enableImageTranslate"
              style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf"
            />
          </div>
        </div>
      </div>
    </div>

    <div class="form-actions">
      <el-button class="reset-btn" @click="handleReset">重置</el-button>
      <el-button type="primary" @click="handleSave">应用</el-button>
    </div>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import { ipc } from '@/utils/ipcRenderer';
import Notification from '@/utils/notification';
import {
  hydrateReferenceDataFromMainCache,
  loadTranslationLanguageList,
} from '@/utils/referenceDataRemote';

const FALLBACK_LANGUAGE_LIST = [
  { code: 'zh', displayName: '简体中文' },
  { code: 'en', displayName: '英语' },
  { code: 'es', displayName: '西班牙语' },
  { code: 'fr', displayName: '法语' },
];

const languageList = ref([...FALLBACK_LANGUAGE_LIST]);

const form = reactive({
  inputSettings: {
    languageSource: 'auto',
    languageTarget: 'en',
  },
  displaySettings: {
    languageSource: 'auto',
    languageTarget: 'zh',
  },
  featureToggles: {
    enableInputTranslate: true,
    enableTextTranslate: true,
    enableImageTranslate: true,
  },
});

const normalizeLanguageCode = (code, fallback) => {
  const value = String(code || '').trim();
  return value || fallback;
};

const applyConfig = (savedConfig) => {
  if (!savedConfig || typeof savedConfig !== 'object') return;
  form.inputSettings.languageSource = 'auto';
  form.inputSettings.languageTarget = normalizeLanguageCode(savedConfig.inputSettings?.languageTarget, 'en');
  form.displaySettings.languageSource = 'auto';
  form.displaySettings.languageTarget = normalizeLanguageCode(savedConfig.displaySettings?.languageTarget, 'zh');
  form.featureToggles.enableInputTranslate = savedConfig.featureToggles?.enableInputTranslate !== false;
  form.featureToggles.enableTextTranslate = savedConfig.featureToggles?.enableTextTranslate !== false;
  form.featureToggles.enableImageTranslate = savedConfig.featureToggles?.enableImageTranslate !== false;
};

const buildPayload = () => ({
  schemaVersion: 1,
  configKind: 'browser',
  IsIndependentConfig: false,
  inputSettings: {
    languageSource: 'auto',
    languageTarget: normalizeLanguageCode(form.inputSettings.languageTarget, 'en'),
  },
  displaySettings: {
    languageSource: 'auto',
    languageTarget: normalizeLanguageCode(form.displaySettings.languageTarget, 'zh'),
  },
  featureToggles: {
    enableInputTranslate: !!form.featureToggles.enableInputTranslate,
    enableTextTranslate: !!form.featureToggles.enableTextTranslate,
    enableImageTranslate: !!form.featureToggles.enableImageTranslate,
  },
  savedAt: new Date().toISOString(),
});

const reloadConfig = async () => {
  try {
    const savedConfig = await ipc.invoke('controller.translateConfigCtr.getTranslateCfgByPlatform_onFile', {
      platform: 'browser',
    });
    applyConfig(savedConfig);
  } catch (error) {
    console.error('[TranslationConfigBrowserPanel] load config failed:', error);
  }
};

const handleSave = async () => {
  try {
    const saveResult = await ipc.invoke('controller.translateConfigCtr.saveTranslateCfgByPlatform_onFile', {
      platform: 'browser',
      ...buildPayload(),
    });
    if (saveResult?.success) {
      Notification.message({ type: 'success', message: '已保存' });
    } else {
      Notification.message({ type: 'error', message: saveResult?.error || '保存失败' });
    }
  } catch (error) {
    Notification.message({ type: 'error', message: '保存失败，请稍后重试' });
    console.error('[TranslationConfigBrowserPanel] save config failed:', error);
  }
};

const handleReset = async () => {
  try {
    const saveResult = await ipc.invoke(
      'controller.translateConfigCtr.saveTranslateCfgByPlatformFromDefaultConfig_onFile',
      { platform: 'browser' },
    );
    if (saveResult?.success) {
      Notification.message({ type: 'success', message: '已重置' });
      await reloadConfig();
    } else {
      Notification.message({ type: 'error', message: saveResult?.error || '重置失败' });
    }
  } catch (error) {
    Notification.message({ type: 'error', message: '重置失败，请稍后重试' });
    console.error('[TranslationConfigBrowserPanel] reset config failed:', error);
  }
};

onMounted(async () => {
  const cached = await hydrateReferenceDataFromMainCache();
  if (cached.langs?.length) languageList.value = cached.langs;
  else {
    try {
      const list = await loadTranslationLanguageList();
      if (list?.length) languageList.value = list;
    } catch (_) {}
  }
  await reloadConfig();
});
</script>

<style scoped>
.browser-translate-global {
  max-width: 600px;
  width: 100%;
  margin: 0;
  box-sizing: border-box;
}

.translate-config {
  background: #fff;
  border-radius: 8px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  text-align: left;
  height: 100%;
  box-sizing: border-box;
}

.config-scroll-area {
  flex: 1;
  overflow-y: auto;
  padding-right: 4px;
}

.config-scroll-area::-webkit-scrollbar {
  width: 6px;
}

.config-scroll-area::-webkit-scrollbar-thumb {
  background: #e1e1e1;
  border-radius: 3px;
}

.translate-settings-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.config-section {
  margin-bottom: 12px;
  overflow: hidden;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  background: #f0fff3;
  position: relative;
}

.section-header::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  width: 4px;
  height: 100%;
  background-color: #2ed36a;
}

.section-title {
  font-size: 14px;
  font-weight: 500;
  color: #262626;
}

.section-content {
  padding: 14px 6px 6px;
}

.form-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 10px 0;
  border-bottom: 1px solid #f5f5f5;
  gap: 12px;
}

.form-item-left {
  display: flex;
  flex-direction: column;
}

.form-label {
  display: flex;
  align-items: center;
  font-size: 14px;
  color: #262626;
  text-align: left;
}

.form-desc {
  font-size: 12px;
  color: #8c8c8c;
  margin-top: 4px;
  text-align: left;
}

.form-col {
  flex: 1;
  min-width: 0;
}

.form-col .form-label {
  margin-bottom: 4px;
}

.form-col .form-desc {
  margin-bottom: 8px;
}

.form-col .el-select {
  width: 100%;
}

.form-actions {
  border-top: 1px solid #f0f0f0;
  padding-top: 10px;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 16px;
}

.form-actions .reset-btn {
  margin-right: 4px;
}
</style>
