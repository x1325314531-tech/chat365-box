<template>
  <div class="config-scroll">
    <!-- 独立配置开关：仅在指定会话时显示 -->
    <div v-if="conversationId" class="setting-independent  independent-config-row">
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
        
    <el-collapse v-model="activeCollapseNames" :class="{ 'config-collapse': !conversationId }">
      
      <!-- 1. 发送翻译设置 -->
      <el-collapse-item name="send">
        <template #title>
          <span class="collapse-title">{{ $t('settings.sendSettings') }}</span>
        </template>
        
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">{{ $t('settings.sendAutoTranslate') }}</div>
            <div class="setting-desc">{{ $t('settings.sendAutoTranslateDesc') }}</div>
          </div>
          <el-switch v-model="config.send.text.isAuto" active-color="#00c853" :disabled="disabled" />
        </div>

        <!-- 发送自动翻译 开启 -->
        <template v-if="config.send.text.isAuto">
          <div class="sub-settings">
            <div class="setting-row compact">
              <div class="setting-info">
                <div class="setting-label-small ">{{ $t('settings.channel') }}</div>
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

            <div class="setting-row-multi compact">
              <div class="setting-block flex-1 mr-4" v-if="config.send.text.autoOptions.channel !== 'ai'">
                <div class="setting-label-small">{{ $t('settings.sourceLang') }}</div>
                <el-select v-model="config.send.text.autoOptions.sourceLang" class="w-full" filterable :disabled="disabled">
                  <el-option v-for="item in options.sourceLanguageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                </el-select>
              </div>
              <div class="setting-block flex-1" :class="{'mr-4': config.send.text.autoOptions.channel === 'ai' && config.send.text.autoOptions.targetLang === 'en'}">
                <div class="setting-label-small">{{ $t('settings.targetLang') }}</div>
                <el-select v-model="config.send.text.autoOptions.targetLang" class="w-full" filterable :disabled="disabled">
                  <el-option v-for="item in options.languageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                </el-select>
              </div>
              <div class="setting-block flex-1" v-if="config.send.text.autoOptions.targetLang === 'en' && config.send.text.autoOptions.channel === 'ai'">
                <div class="setting-label-small">{{ $t('settings.englishType') }}</div>
                <el-select v-model="config.send.text.aiConfig.englishDialect" class="w-full" :disabled="disabled">
                  <el-option v-for="item in options.enLangOptions" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
              </div>
            </div>

            <div class="setting-row compact">
              <div class="setting-info">
                <div class="setting-label-small setting-label-size">{{ $t('settings.translatePreview') }}</div>
                <div class="setting-desc">{{ $t('settings.translatePreviewDesc') }}</div>
              </div>
              <el-switch v-model="config.send.text.autoOptions.showPreview" active-color="#00c853" :disabled="disabled" />
            </div>

            <div class="setting-row compact">
              <div class="setting-info">
                <div class="setting-label-small setting-label-size">{{ $t('settings.blockChineseTrans') }}</div>
                <div class="setting-desc">{{ $t('settings.blockChineseTransDesc') }}</div>
              </div>
              <el-switch v-model="config.send.text.autoOptions.blockContainsZh" active-color="#00c853" :disabled="disabled" />
            </div>

            <!-- 当选择AI通道的时候 -->
            <template v-if="config.send.text.autoOptions.channel === 'ai'">
              <div class="setting-row compact">
                <div class="setting-info">
                  <div class="setting-label-small ">{{ $t('settings.selectModel') }}</div>
                  <div class="setting-desc">{{ $t('settings.AImodelDesc') }}</div>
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


              <div class="setting-row compact">
                <div class="setting-info">
                  <div class="setting-label-small">{{ $t('settings.historyCountPrefix') + $t('settings.historyCountSuffix') }}</div>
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

              <div class="setting-row compact">
                <div class="setting-info">
                  <div class="setting-label-small setting-label-size">{{ $t('settings.aiPolishingSwitch') }}</div>
                  <div class="setting-desc">{{ $t('settings.aiPolishingSwitchTerm') }}</div>
                </div>
                <el-switch v-model="config.send.text.aiConfig.polish.isEnabled" active-color="#00c853" :disabled="disabled" />
              </div>

              <!-- 润色设置 -->
              <template v-if="config.send.text.aiConfig.polish.isEnabled">
                <div class="sub-settings nested">
                  <div class="setting-row compact">
                    <div class="setting-info">
                      <div class="setting-label-small">{{ $t('settings.selectModel') }}</div>
                      <div class="setting-desc">{{ $t('settings.modelDesc') }}</div>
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

                  <div class="setting-row compact">
                    <div class="setting-info">
                      <div class="setting-label-small">{{ $t('settings.historyCountPrefix') + $t('settings.historyCountSuffix') }}</div>
                    </div>
                    <el-select v-model="config.send.text.aiConfig.polish.historyContext.count" style="width: 100px" :disabled="disabled">
                      <el-option 
                        v-for="item in options.historyCountOptions" 
                        :key="item.value" 
                        :label="item.label" 
                        :value="item.value" 
                      />
                    </el-select>
                  </div>

                  <div class="setting-row-multi compact">
                    <div class="setting-block flex-1 mr-4">
                      <div class="setting-label-small">{{ $t('settings.toneWithLabel') }}</div>
                      <el-select v-model="config.send.text.aiConfig.polish.style.tone" class="w-full" :disabled="disabled">
                        <el-option
                        v-for="item in options.toneOptions"
                        :key="item.value"
                        :label="item.label"
                         :value="item.value"
                        />
                        <!-- <el-option label="幽默" value="humorous" />
                        <el-option label="正式" value="formal" />
                        <el-option label="亲切" value="friendly" />
                        <el-option label="专业" value="professional" /> -->
                      </el-select>
                    </div>
                    <div class="setting-block flex-1 mr-4">
                      <div class="setting-label-small">{{ $t('settings.themeWithLabel') }}</div>
                      <el-select v-model="config.send.text.aiConfig.polish.style.theme" class="w-full" :disabled="disabled">
                        <el-option
                        v-for="item in options.themeOptions"
                        :key="item.value"
                        :label="item.label"
                         :value="item.value"
                        />
                        <!-- <el-option label="商务" value="business" />
                        <el-option label="日常" value="daily" />
                        <el-option label="常规沟通" value="general" /> -->
                      </el-select>
                    </div>
                    <div class="setting-block flex-1">
                      <div class="setting-label-small">{{ $t('settings.roleWithLabel') }}</div>
                      <el-select v-model="config.send.text.aiConfig.polish.style.role" class="w-full" :disabled="disabled">
                        <el-option
                        v-for="item in options.roleOptions"
                        :key="item.value"
                        :label="item.label"
                         :value="item.value"
                        />
                        <!-- <el-option label="客服" value="customer_service" />
                        <el-option label="朋友" value="friend" />
                        <el-option label="销售" value="sales" /> -->
                      </el-select>
                    </div>
                  </div>
                </div>
              </template>
            </template>
          </div>
        </template>

        <!-- 发送自动翻译 关闭 -->
        <template v-else>
          <div class="sub-settings">
            <div class="setting-row compact">
              <div class="setting-info">
                <div class="setting-label-small setting-label-size ">{{ $t('settings.sendMsgSettings') }}</div>
                <div class="setting-desc">{{ $t('settings.sendMsgSettingsDesc') }}</div>
              </div>
              <el-switch v-model="config.send.text.manualOptions.showTranslationBelow" active-color="#00c853" :disabled="disabled" />
            </div>

            <div class="setting-row compact">
              <div class="setting-info">
                <div class="setting-label-small">{{ $t('settings.channel') }}</div>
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

            <div class="setting-row-multi compact">
              <div class="setting-block flex-1 mr-4">
                <div class="setting-label-small">{{ $t('settings.sourceLang') }}</div>
                <el-select v-model="config.send.text.manualOptions.sourceLang" class="w-full" filterable :disabled="disabled">
                  <el-option v-for="item in options.sourceLanguageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                </el-select>
              </div>
              <div class="setting-block flex-1">
                <div class="setting-label-small">{{ $t('settings.targetLang') }}</div>
                <el-select v-model="config.send.text.manualOptions.targetLang" class="w-full" filterable :disabled="disabled">
                  <el-option v-for="item in options.languageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                </el-select>
              </div>
            </div>

            <div class="setting-row compact">
              <div class="setting-info">
                <div class="setting-label-small setting-label-size">{{ $t('settings.blockChinese') }}</div>
                <div class="setting-desc">{{ $t('settings.blockChineseDesc') }}</div>
              </div>
              <el-switch v-model="config.send.text.manualOptions.blockZhMessage" active-color="#00c853" :disabled="disabled" />
            </div>
          </div>
        </template>

        <!-- 设置语音翻译发送消息 -->
        <div class="setting-row" style="margin-top: 5px; border-top: 1px dashed #ebeef5; padding-top: 15px;">
          <div class="setting-info">
            <div class="setting-label">{{ $t('settings.voiceSendSettings') }}</div>
            <div class="setting-desc">{{ $t('settings.voiceTransDesc') }}</div>
          </div>
          <el-switch v-model="config.send.voice.showTranslationBelow" active-color="#00c853" :disabled="disabled" />
        </div>
        
        <template v-if="config.send.voice.showTranslationBelow">
          <div class="sub-settings">
            <div class="setting-row compact">
              <div class="setting-info">
                <div class="setting-label-small">{{ $t('settings.channel') }}</div>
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

            <div class="setting-row-multi compact">
              <div class="setting-block flex-1 mr-4">
                <div class="setting-label-small">{{ $t('settings.voiceSourceLang') }}</div>
                <el-select v-model="config.send.voice.sourceLang" class="w-full" filterable :disabled="disabled">
                  <el-option v-for="item in options.languageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                </el-select>
              </div>
              <div class="setting-block flex-1">
                <div class="setting-label-small">{{ $t('settings.voiceTargetLang') }}</div>
                <el-select v-model="config.send.voice.targetLang" class="w-full" filterable :disabled="disabled">
                  <el-option v-for="item in options.languageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                </el-select>
              </div>
            </div>
          </div>
        </template>
      </el-collapse-item>

      <!-- 2. 消息接收设置 -->
      <el-collapse-item name="receive">
        <template #title>
          <span class="collapse-title">{{ $t('settings.receiveSettings') }}</span>
        </template>
        
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">{{ $t('settings.receiveAutoTranslate') }}</div>
            <div class="setting-desc">{{ $t('settings.receiveAutoTranslateDesc') }}</div>
          </div>
          <el-switch v-model="config.receive.text.isAuto" active-color="#00c853" :disabled="disabled" />
        </div>

        <template v-if="config.receive.text.isAuto">
          <div class="sub-settings">
            <div class="setting-row compact">
              <div class="setting-info">
                <div class="setting-label-small">{{ $t('settings.channel') }}</div>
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

            <div class="setting-row-multi compact">
              <div class="setting-block flex-1 mr-4" v-if="config.receive.text.autoOptions.channel !== 'ai'">
                <div class="setting-label-small">{{ $t('settings.sourceLang') }}</div>
                <el-select v-model="config.receive.text.autoOptions.sourceLang" class="w-full" filterable :disabled="disabled">
                  <el-option v-for="item in options.sourceLanguageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                </el-select>
              </div>
              <div class="setting-block flex-1" :class="{'mr-4': config.receive.text.autoOptions.channel === 'ai' && config.receive.text.autoOptions.targetLang === 'en'}">
                <div class="setting-label-small">{{ $t('settings.targetLang') }}</div>
                <el-select v-model="config.receive.text.autoOptions.targetLang" class="w-full" filterable :disabled="disabled">
                  <el-option v-for="item in options.languageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                </el-select>
              </div>
              <div class="setting-block flex-1" v-if="config.receive.text.autoOptions.targetLang === 'en' && config.receive.text.autoOptions.channel === 'ai'">
                <div class="setting-label-small">{{ $t('settings.englishType') }}</div>
                <el-select v-model="config.receive.text.autoOptions.enLangOption" class="w-full" :disabled="disabled">
                  <el-option v-for="item in options.enLangOptions" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
              </div>
            </div>
          </div>
        </template>

        <!-- 设置语音翻译接收消息 -->
        <div class="setting-row" style="margin-top: 5px; border-top: 1px dashed #ebeef5; padding-top: 15px;">
          <div class="setting-info">
            <div class="setting-label">{{ $t('settings.voiceReceiveSettings') }}</div>
            <div class="setting-desc">{{ $t('settings.voiceTransDesc') }}</div>
          </div>
          <el-switch v-model="config.receive.voice.showTranslationBelow" active-color="#00c853" :disabled="disabled" />
        </div>
        
        <template v-if="config.receive.voice.showTranslationBelow">
          <div class="sub-settings">
            <div class="setting-row compact">
              <div class="setting-info">
                <div class="setting-label-small">{{ $t('settings.channel') }}</div>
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

            <div class="setting-row-multi compact">
              <div class="setting-block flex-1 mr-4">
                <div class="setting-label-small">{{ $t('settings.voiceSourceLang') }}</div>
                <el-select v-model="config.receive.voice.sourceLang" class="w-full" filterable :disabled="disabled">
                  <el-option v-for="item in options.sourceLanguageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                </el-select>
              </div>
              <div class="setting-block flex-1">
                <div class="setting-label-small">{{ $t('settings.voiceTargetLang') }}</div>
                <el-select v-model="config.receive.voice.targetLang" class="w-full" filterable :disabled="disabled">
                  <el-option v-for="item in options.languageOptions" :key="item.code" :label="item.displayName" :value="item.code" />
                </el-select>
              </div>
            </div>
          </div>
        </template>

        <div class="setting-row" style="margin-top: 5px; border-top: 1px dashed #ebeef5; padding-top: 15px;">
          <div class="setting-info">
            <div class="setting-label">{{ $t('settings.manualTranslation') }}</div>
            <div class="setting-desc">{{ $t('settings.manualTranslationDesc') }}</div>
          </div>
          <el-switch v-model="config.chat.manualTranslation" active-color="#00c853" :disabled="disabled" />
        </div>
      </el-collapse-item>

      <!-- 3. 聊天界面与信息 -->
      <el-collapse-item name="chat" v-if="showChatConfig">
        <template #title>
          <span class="collapse-title">{{ $t('aside.tabs.chat') || $t('settings.chatListSettings') }}</span>
        </template>
        
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">{{ $t('settings.showTranslateConfig') }}</div>
            <div class="setting-desc">{{ $t('settings.showTranslateConfigDesc') }}</div>
          </div>
          <el-switch v-model="config.chat.showConfigInChat" active-color="#00c853" :disabled="disabled" />
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">{{ $t('settings.showSourcePlatform') }}</div>
            <div class="setting-desc">{{ $t('settings.showSourcePlatformDesc') }}</div>
          </div>
          <el-switch v-model="config.chat.showSourcePlatform" active-color="#00c853" :disabled="disabled" />
        </div>
      </el-collapse-item>

    </el-collapse>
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
</script>

<style scoped>
.config-scroll {
  flex: 1;
  overflow-y: auto;
  padding-bottom: 20px;
  padding-right: 10px;
  container-type: inline-size;
  container-name: configPanel;
}

.independent-config-row {
  margin-bottom: 15px;
  background: #fcfdfc;
  padding: 12px 15px;
  border-radius: 8px;
  border: 1px dashed #2ed36a;
}
.config-scroll::-webkit-scrollbar-button {
  display: none;
}
.config-collapse { 
  width: 600px;
}
/* 优化折叠面板标题 */
.collapse-title {
  font-weight: 500;
  font-size: 15px;
  color: #333;
  padding-left: 10px;
  line-height: 1;
}

/* 自定义折叠面板样式，更紧凑 */
:deep(.el-collapse) {
  border-top: none;
  border-bottom: none;
}
:deep(.el-collapse-item__header) {
  background-color: #F0FFF0;
  border-bottom: 1px solid #ebeef5;
  border-radius: 4px;
  margin-bottom: 8px;
  padding: 0 12px 0 0;
  height: 40px;
  line-height: 40px;

}
:deep(.el-collapse-item__header)::before{
  background-color: #2ed36a;
   content: '';
   display: block;
   width: 3px;
   height: 100%;

  
}
:deep(.el-collapse-item__wrap) {
  border-bottom: none;
  padding: 5px 12px;
}
:deep(.el-switch) { 
     --el-switch-on-color: #2ed36a;
}
/* 统一间距的通用行样式 */
.setting-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 0;
  border-bottom: 1px solid #f0f2f5;
}
.setting-independent { 
    display: flex;
  justify-content: space-between;
  align-items: center;
}
.setting-row:last-child {
  border-bottom: none;
}

/* 紧凑模式下的行距优化 */
.setting-row.compact {
  padding: 8px 0;
}

.setting-info {
  flex: 1;
  padding-right: 20px;
  text-align: left;
}

/* 主标题 */
.setting-label {
  font-size: 15px;
  font-weight: 600;
  color: #333;
  margin-bottom: 2px;
}

/* 附属说明文字 */
.setting-desc {
  font-size: 12px;
  color: #909399;
  line-height: 1.3;
}

/* 块状设置项 */
.setting-block {
  margin-top: 10px;
  margin-bottom: 2px;
}

/* 小标题 */
.setting-label-small {
  font-size: 13px;
  color: #606266;
  margin-bottom: 4px;
  display: flex;
  align-items: baseline;
}
.setting-label-size {
  font-size: 14px;
  color: #333;
  font-weight: 600;
}
/* 多行组合块的间距优化 */
.setting-row-multi {
  display: flex;
  margin-top: 5px;
}
.setting-row-multi.compact {
  margin-top: 0px;
  margin-bottom: 6px;
}

/* 子级配置面板，带有轻微背景色区分层级 */
.sub-settings {
  border-radius: 4px;
  padding: 6px 12px;
  margin: 8px 0;
  border: 1px solid #ebeef5;
}

/* 嵌套子配置面板（例如AI润色） */
.sub-settings.nested {
  margin: 6px 0 10px;
  background-color: #f6f8f7;
  border-left: 3px solid #2ed36a;
  border-radius: 0 4px 4px 0;
  border-top: none;
  border-bottom: none;
  border-right: none;
}

.flex-1 {
  flex: 1;
}

.mr-4 {
  margin-right: 12px;
}

.w-full {
  width: 100%;
}

/* 窄屏/侧边栏自适应布局（容器查询） */
@container configPanel (max-width: 350px) {
  /* 多列布局变为单列 */
  .setting-row-multi {
    flex-direction: column;
  }
  .setting-row-multi .setting-block {
    margin-right: 0;
    margin-bottom: 10px;
  }
  .setting-row-multi .setting-block:last-child {
    margin-bottom: 0;
  }
  .setting-row-multi.compact {
    margin-bottom: 8px;
  }

  /* 含有 select 的配置行改为上下排布 */
  .setting-row.compact:has(.el-select) {
    flex-direction: column;
    align-items: flex-start;
  }
  .setting-row.compact:has(.el-select) .setting-info {
    width: 100%;
    padding-right: 0;
    margin-bottom: 6px;
  }
  .setting-row.compact:has(.el-select) .el-select {
    width: 100% !important;
  }

  /* 隐藏占空间的描述性小字 */
  .setting-desc {
    display: none;
  }

  /* 隐藏小字后，适当缩减行间距让界面更紧凑 */
  .setting-row {
    padding: 6px 0;
  }
}
</style>
