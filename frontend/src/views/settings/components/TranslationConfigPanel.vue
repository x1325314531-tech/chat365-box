<template>
  <div class="fb-translate-global translate-config">
    <!-- 独立配置开关：仅在指定会话时显示 -->
    <div v-if="conversationId" class="setting-independent independent-config-row">
      <div class="setting-info">
        <div class="setting-label">{{ $t('settings.independentConfig') }}</div>
        <div class="setting-desc">{{ $t('settings.independentConfigDesc') }}</div>
      </div>
      <el-switch 
        :model-value="isIndependent" 
        active-color="#00c853" 
        @update:model-value="$emit('update:isIndependent', $event)" 
      />
    </div>

    <div class="config-scroll-area">
      <div class="top-tabs">
        <button
          type="button"
          class="top-tab"
          :class="{ active: activeTopTab === 'send' }"
          @click="activeTopTab = 'send'"
        >
          {{ $t('settings.sendSettings') }}
        </button>
        <button
          type="button"
          class="top-tab"
          :class="{ active: activeTopTab === 'receive' }"
          @click="activeTopTab = 'receive'"
        >
          {{ $t('settings.receiveSettings') }}
        </button>
        <button
          v-if="showChatConfig"
          type="button"
          class="top-tab"
          :class="{ active: activeTopTab === 'chat' }"
          @click="activeTopTab = 'chat'"
        >
          {{ $t('aside.tabs.chat') || $t('settings.chatListSettings') }}
        </button>
      </div>

      <!-- 1. 发送设置标签页 -->
      <div v-if="activeTopTab === 'send'" class="tab-content">
        <div class="config-section">
          <div class="section-header">
            <span class="section-title">{{ $t('settings.sendAutoTranslate') }}</span>
          </div>
          <div class="section-content">
            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">{{ $t('settings.sendAutoTranslate') }}</div>
                <div class="form-desc">{{ $t('settings.sendAutoTranslateDesc') }}</div>
              </div>
              <el-switch v-model="config.send.text.isAuto" active-color="#00c853" :disabled="disabled" />
            </div>

            <!-- 自动翻译开启时的选项 -->
            <template v-if="config.send.text.isAuto">
              <div class="form-item">
                <div class="form-item-left">
                  <div class="form-label">{{ $t('settings.channel') }}</div>
                </div>
                <el-select v-model="config.send.text.autoOptions.channel" style="width: 140px" :disabled="disabled">
                  <el-option 
                    v-for="item in options.sendAutoChannelOptions" 
                    :key="item.value" 
                    :label="item.label" 
                    :value="item.value" 
                  />
                </el-select>
              </div>

              <div class="form-row-lang">
                <div class="form-col" v-if="config.send.text.autoOptions.channel !== 'ai'">
                  <div class="form-label">{{ $t('settings.sourceLang') }}</div>
                  <el-select v-model="config.send.text.autoOptions.sourceLang" class="w-full" filterable :disabled="disabled">
                    <el-option v-for="item in options.autoLanguageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                  </el-select>
                </div>
                <div class="form-col">
                  <div class="form-label">{{ $t('settings.targetLang') }}</div>
                  <el-select v-model="config.send.text.autoOptions.targetLang" class="w-full" filterable :disabled="disabled">
                    <el-option v-for="item in options.languageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                  </el-select>
                </div>
              </div>

              <div class="form-col" v-if="config.send.text.autoOptions.targetLang === 'en' && config.send.text.autoOptions.channel === 'ai'" style="margin-bottom: 15px;">
                <div class="form-label">{{ $t('settings.englishType') }}</div>
                <el-select v-model="config.send.text.aiConfig.englishDialect" class="w-full" :disabled="disabled">
                  <el-option v-for="item in options.enLangOptions" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
              </div>

              <div class="form-item">
                <div class="form-item-left">
                  <div class="form-label">{{ $t('settings.translatePreview') }}</div>
                  <div class="form-desc">{{ $t('settings.translatePreviewDesc') }}</div>
                </div>
                <el-switch v-model="config.send.text.autoOptions.showPreview" active-color="#00c853" :disabled="disabled" />
              </div>

              <div class="form-item">
                <div class="form-item-left">
                  <div class="form-label">{{ $t('settings.blockChineseTrans') }}</div>
                  <div class="form-desc">{{ $t('settings.blockChineseTransDesc') }}</div>
                </div>
                <el-switch v-model="config.send.text.autoOptions.blockContainsZh" active-color="#00c853" :disabled="disabled" />
              </div>

              <!-- AI通道设置 -->
              <template v-if="config.send.text.autoOptions.channel === 'ai'">
                <div class="form-item">
                  <div class="form-item-left">
                    <div class="form-label">{{ $t('settings.selectModel') }}</div>
                    <div class="form-desc">{{ $t('settings.AImodelDesc') }}</div>
                  </div>
                  <el-select v-model="config.send.text.aiConfig.model" style="width: 140px" :disabled="disabled">
                    <el-option 
                      v-for="item in options.aiModelOptions" 
                      :key="item.value" 
                      :label="item.label" 
                      :value="item.value" 
                    />
                  </el-select>
                </div>

                <div class="form-item">
                  <div class="form-item-left">
                    <div class="form-label">{{ $t('settings.historyCountPrefix') + $t('settings.historyCountSuffix') }}</div>
                  </div>
                  <el-select v-model="config.send.text.aiConfig.historyContext.count" style="width: 100px" :disabled="disabled">
                    <el-option 
                      v-for="item in options.historyCountOptions" 
                      :key="item.value" 
                      :label="item.label" 
                      :value="item.value" 
                    />
                  </el-select>
                </div>

                <div class="form-item">
                  <div class="form-item-left">
                    <div class="form-label">{{ $t('settings.aiPolishingSwitch') }}</div>
                    <div class="form-desc">{{ $t('settings.aiPolishingSwitchTerm') }}</div>
                  </div>
                  <el-switch v-model="config.send.text.aiConfig.polish.isEnabled" active-color="#00c853" :disabled="disabled" />
                </div>

                <!-- AI润色设置 -->
                <div v-if="config.send.text.aiConfig.polish.isEnabled" class="sub-settings-card">
                  <div class="form-item">
                    <div class="form-item-left">
                      <div class="form-label">{{ $t('settings.selectModel') }}</div>
                    </div>
                    <el-select v-model="config.send.text.aiConfig.polish.model" style="width: 140px" :disabled="disabled">
                      <el-option 
                        v-for="item in options.aiModelOptions" 
                        :key="item.value" 
                        :label="item.label" 
                        :value="item.value" 
                      />
                    </el-select>
                  </div>
                  <div class="form-row-lang">
                    <div class="form-col">
                      <div class="form-label">{{ $t('settings.toneWithLabel') }}</div>
                      <el-select v-model="config.send.text.aiConfig.polish.style.tone" :disabled="disabled">
                        <el-option v-for="item in options.toneOptions" :key="item.value" :label="item.label" :value="item.value" />
                      </el-select>
                    </div>
                    <div class="form-col">
                      <div class="form-label">{{ $t('settings.themeWithLabel') }}</div>
                      <el-select v-model="config.send.text.aiConfig.polish.style.theme" :disabled="disabled">
                        <el-option v-for="item in options.themeOptions" :key="item.value" :label="item.label" :value="item.value" />
                      </el-select>
                    </div>
                    <div class="form-col">
                      <div class="form-label">{{ $t('settings.roleWithLabel') }}</div>
                      <el-select v-model="config.send.text.aiConfig.polish.style.role" :disabled="disabled">
                        <el-option v-for="item in options.roleOptions" :key="item.value" :label="item.label" :value="item.value" />
                      </el-select>
                    </div>
                  </div>
                </div>
              </template>
            </template>

            <!-- 手动翻译（自动翻译关闭时） -->
            <template v-else>
              <div class="form-item">
                <div class="form-item-left">
                  <div class="form-label">{{ $t('settings.sendMsgSettings') }}</div>
                  <div class="form-desc">{{ $t('settings.sendMsgSettingsDesc') }}</div>
                </div>
                <el-switch v-model="config.send.text.manualOptions.showTranslationBelow" active-color="#00c853" :disabled="disabled" />
              </div>

              <div class="form-item">
                <div class="form-item-left">
                  <div class="form-label">{{ $t('settings.channel') }}</div>
                </div>
                <el-select v-model="config.send.text.manualOptions.channel" style="width: 140px" :disabled="disabled">
                  <el-option 
                    v-for="item in options.commonChannelOptions" 
                    :key="item.value" 
                    :label="item.label" 
                    :value="item.value" 
                  />
                </el-select>
              </div>

              <div class="form-row-lang">
                <div class="form-col">
                  <div class="form-label">{{ $t('settings.sourceLang') }}</div>
                  <el-select v-model="config.send.text.manualOptions.sourceLang" class="w-full" filterable :disabled="disabled">
                    <el-option v-for="item in options.sourceLanguageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                  </el-select>
                </div>
                <div class="form-col">
                  <div class="form-label">{{ $t('settings.targetLang') }}</div>
                  <el-select v-model="config.send.text.manualOptions.targetLang" class="w-full" filterable :disabled="disabled">
                    <el-option v-for="item in options.languageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                  </el-select>
                </div>
              </div>

              <div class="form-item">
                <div class="form-item-left">
                  <div class="form-label">{{ $t('settings.blockChinese') }}</div>
                  <div class="form-desc">{{ $t('settings.blockChineseDesc') }}</div>
                </div>
                <el-switch v-model="config.send.text.manualOptions.blockZhMessage" active-color="#00c853" :disabled="disabled" />
              </div>
            </template>
          </div>
        </div>

        <!-- 语音发送设置 -->
        <div class="config-section">
          <div class="section-header">
            <span class="section-title">{{ $t('settings.voiceSendSettings') }}</span>
          </div>
          <div class="section-content">
            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">{{ $t('settings.voiceSendSettings') }}</div>
                <div class="form-desc">{{ $t('settings.voiceTransDesc') }}</div>
              </div>
              <el-switch v-model="config.send.voice.showTranslationBelow" active-color="#00c853" :disabled="disabled" />
            </div>
            
            <template v-if="config.send.voice.showTranslationBelow">
              <div class="form-item">
                <div class="form-item-left">
                  <div class="form-label">{{ $t('settings.channel') }}</div>
                </div>
                <el-select v-model="config.send.voice.channel" style="width: 140px" :disabled="disabled">
                  <el-option 
                    v-for="item in options.commonChannelOptions" 
                    :key="item.value" 
                    :label="item.label" 
                    :value="item.value" 
                  />
                </el-select>
              </div>

              <div class="form-row-lang">
                <div class="form-col">
                  <div class="form-label">{{ $t('settings.voiceSourceLang') }}</div>
                  <el-select v-model="config.send.voice.sourceLang" class="w-full" filterable :disabled="disabled">
                    <el-option v-for="item in options.languageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                  </el-select>
                </div>
                <div class="form-col">
                  <div class="form-label">{{ $t('settings.voiceTargetLang') }}</div>
                  <el-select v-model="config.send.voice.targetLang" class="w-full" filterable :disabled="disabled">
                    <el-option v-for="item in options.languageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                  </el-select>
                </div>
              </div>
            </template>
          </div>
        </div>
      </div>

      <!-- 2. 接收设置标签页 -->
      <div v-if="activeTopTab === 'receive'" class="tab-content">
        <div class="config-section">
          <div class="section-header">
            <span class="section-title">{{ $t('settings.receiveAutoTranslate') }}</span>
          </div>
          <div class="section-content">
            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">{{ $t('settings.receiveAutoTranslate') }}</div>
                <div class="form-desc">{{ $t('settings.receiveAutoTranslateDesc') }}</div>
              </div>
              <el-switch v-model="config.receive.text.isAuto" active-color="#00c853" :disabled="disabled" />
            </div>

            <template v-if="config.receive.text.isAuto">
              <div class="form-item">
                <div class="form-item-left">
                  <div class="form-label">{{ $t('settings.channel') }}</div>
                </div>
                <el-select v-model="config.receive.text.autoOptions.channel" style="width: 140px" :disabled="disabled">
                  <el-option 
                    v-for="item in options.commonChannelOptions" 
                    :key="item.value" 
                    :label="item.label" 
                    :value="item.value" 
                  />
                </el-select>
              </div>

              <div class="form-row-lang">
                <div class="form-col" v-if="config.receive.text.autoOptions.channel !== 'ai'">
                  <div class="form-label">{{ $t('settings.sourceLang') }}</div>
                  <el-select v-model="config.receive.text.autoOptions.sourceLang" class="w-full" filterable :disabled="disabled">
                    <el-option v-for="item in options.autoLanguageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                  </el-select>
                </div>
                <div class="form-col">
                  <div class="form-label">{{ $t('settings.targetLang') }}</div>
                  <el-select v-model="config.receive.text.autoOptions.targetLang" class="w-full" filterable :disabled="disabled">
                    <el-option v-for="item in options.languageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                  </el-select>
                </div>
              </div>

              <div class="form-col" v-if="config.receive.text.autoOptions.targetLang === 'en' && config.receive.text.autoOptions.channel === 'ai'" style="margin-bottom: 15px;">
                <div class="form-label">{{ $t('settings.englishType') }}</div>
                <el-select v-model="config.receive.text.autoOptions.enLangOption" class="w-full" :disabled="disabled">
                  <el-option v-for="item in options.enLangOptions" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
              </div>
            </template>
          </div>
        </div>

        <div class="config-section">
          <div class="section-header">
            <span class="section-title">{{ $t('settings.voiceReceiveSettings') }}</span>
          </div>
          <div class="section-content">
            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">{{ $t('settings.voiceReceiveSettings') }}</div>
                <div class="form-desc">{{ $t('settings.voiceTransDesc') }}</div>
              </div>
              <el-switch v-model="config.receive.voice.showTranslationBelow" active-color="#00c853" :disabled="disabled" />
            </div>
            
            <template v-if="config.receive.voice.showTranslationBelow">
              <div class="form-item">
                <div class="form-item-left">
                  <div class="form-label">{{ $t('settings.channel') }}</div>
                </div>
                <el-select v-model="config.receive.voice.channel" style="width: 140px" :disabled="disabled">
                  <el-option 
                    v-for="item in options.commonChannelOptions" 
                    :key="item.value" 
                    :label="item.label" 
                    :value="item.value" 
                  />
                </el-select>
              </div>

              <div class="form-row-lang">
                <div class="form-col">
                  <div class="form-label">{{ $t('settings.voiceSourceLang') }}</div>
                  <el-select v-model="config.receive.voice.sourceLang" class="w-full" filterable :disabled="disabled">
                    <el-option v-for="item in options.sourceLanguageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                  </el-select>
                </div>
                <div class="form-col">
                  <div class="form-label">{{ $t('settings.voiceTargetLang') }}</div>
                  <el-select v-model="config.receive.voice.targetLang" class="w-full" filterable :disabled="disabled">
                    <el-option v-for="item in options.languageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                  </el-select>
                </div>
              </div>
            </template>
          </div>
        </div>

        <div class="config-section">
          <div class="section-header">
            <span class="section-title">{{ $t('settings.manualTranslation') }}</span>
          </div>
          <div class="section-content">
            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">{{ $t('settings.manualTranslation') }}</div>
                <div class="form-desc">{{ $t('settings.manualTranslationDesc') }}</div>
              </div>
              <el-switch v-model="config.chat.manualTranslation" active-color="#00c853" :disabled="disabled" />
            </div>
          </div>
        </div>
      </div>

      <!-- 3. 聊天界面与信息标签页 -->
      <div v-if="activeTopTab === 'chat'" class="tab-content">
        <div class="config-section">
          <div class="section-header">
            <span class="section-title">{{ $t('aside.tabs.chat') || $t('settings.chatListSettings') }}</span>
          </div>
          <div class="section-content">
            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">{{ $t('settings.showTranslateConfig') }}</div>
                <div class="form-desc">{{ $t('settings.showTranslateConfigDesc') }}</div>
              </div>
              <el-switch v-model="config.chat.showConfigInChat" active-color="#00c853" :disabled="disabled" />
            </div>

            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">{{ $t('settings.showSourcePlatform') }}</div>
                <div class="form-desc">{{ $t('settings.showSourcePlatformDesc') }}</div>
              </div>
              <el-switch v-model="config.chat.showSourcePlatform" active-color="#00c853" :disabled="disabled" />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>

import { ref } from 'vue'

const props = defineProps({
  config: {
    type: Object,
    required: true
  },
  options: {
    type: Object,
    required: true
  },
  disabled: {
    type: Boolean,
    default: false
  },
  showChatConfig: {
    type: Boolean,
    default: true
  },
  conversationId: {
    type: String,
    default: ''
  },
  isIndependent: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['update:isIndependent'])

// 默认展开所有面板
const activeCollapseNames = ref(['send'])
const sendNotAuto = ref(false)

// 布局切换：send | receive | chat
const activeTopTab = ref('send')
</script>

<style scoped>
.fb-translate-global {
  max-width: 600px;
  width: 100%;
  margin: 0;
  box-sizing: border-box;
  container-type: inline-size;
  container-name: configPanel;
}

.translate-config {
  background: #fff;
  border-radius: 8px;
  padding: 0;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  text-align: left;
  height: 100%;
  box-sizing: border-box;
}
.setting-info { 
  font-size: 12px;
  color:#909399
}
.config-scroll-area {
  flex: 1;
  overflow-y: auto;
  padding-right: 10px;
  padding-bottom: 20px;
}

.config-scroll-area::-webkit-scrollbar {
  width: 6px;
}

.config-scroll-area::-webkit-scrollbar-thumb {
  background: #e1e1e1;
  border-radius: 3px;
}

/* 顶部标签页 */
.top-tabs {
  display: flex;
  gap: 8px;
  margin-top: 8px;
  margin-bottom: 12px;
}

.top-tab {
  flex: 1;
  border: 1px solid #d1d5db;
  background: #fff;
  color: #374151;
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.top-tab:hover:not(.active) {
  border-color: #3b82f6;
  color: #3b82f6;
}

.top-tab.active {
  border-color: #3b82f6;
  background: #eff6ff;
  color: #1d4ed8;
}

/* 独立配置行 */
.independent-config-row {
  margin-bottom: 15px;
  background: #fcfdfc;
  padding: 12px 15px;
  border-radius: 8px;
  border: 1px dashed #2ed36a;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

/* 配置分段 */
.config-section {
  margin-bottom: 16px;
  border: 1px solid #f0f0f0;
  border-radius: 8px;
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
  font-weight: 600;
  color: #262626;
}

.section-content {
  padding: 10px 12px;
}

/* 表单项 */
.form-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 12px 0;
  border-bottom: 1px solid #f5f5f5;
  gap: 12px;
}

.form-item:last-child {
  border-bottom: none;
}

.form-item-left {
  display: flex;
  flex-direction: column;
  flex: 1;
}

.form-label {
  display: flex;
  align-items: center;
  font-size: 14px;
  font-weight: 500;
  color: #333;
  text-align: left;
  margin-bottom: 4px;
}

.form-desc {
  font-size: 12px;
  color: #8c8c8c;
  line-height: 1.4;
  text-align: left;
}

/* 语言选择行 */
.form-row-lang {
  display: flex;
  gap: 12px;
  padding: 10px 0;
  width: 100%;
}

.form-col {
  flex: 1;
  min-width: 0;
}

.form-col .form-label {
  margin-bottom: 8px;
  font-size: 13px;
  color: #606266;
}

.form-col .el-select {
  width: 100%;
}

/* 子配置卡片（如AI润色） */
.sub-settings-card {
  margin: 10px 0;
  padding: 12px;
  background-color: #f9fafb;
  border-left: 3px solid #2ed36a;
  border-radius: 0 4px 4px 0;
}

.w-full {
  width: 100%;
}

/* 窄屏/侧边栏自适应布局（容器查询） */
@container configPanel (max-width: 380px) {
  .form-row-lang {
    flex-direction: column;
    gap: 10px;
  }
  
  .form-item {
    flex-direction: column;
    align-items: stretch;
  }
  
  .form-item .el-select,
  .form-item .el-switch {
    align-self: flex-start;
    margin-top: 4px;
  }

  .form-desc {
    display: none; /* 极窄情况下隐藏描述以节省空间 */
  }
}
</style>
