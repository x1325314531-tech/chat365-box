<template>
  <div class="form-row compact-row">
    <div class="form-col">
      <div class="form-label compact-label">{{ channelLabel }}</div>
      <el-select :model-value="channel" :disabled="disabled || channelDisabled" @update:model-value="emit('update:channel', $event)">
        <el-option label="Google" value="Baidu" /> 
      </el-select>
    </div>
    <div class="form-col">
      <div class="form-label compact-label">{{ sourceLabel }}</div>
      <el-select :model-value="sourceLang" :disabled="disabled" @update:model-value="emit('update:sourceLang', $event)">
        <el-option v-if="includeSourceAuto" label="自动识别" value="auto" />
        <el-option v-for="lang in languageList" :key="lang.code" :label="lang.displayName" :value="lang.code" />
      </el-select>
    </div>
    <div class="form-col">
      <div class="form-label compact-label">{{ targetLabel }}</div>
      <el-select :model-value="targetLang" :disabled="disabled" @update:model-value="emit('update:targetLang', $event)">
        <el-option v-for="lang in languageList" :key="lang.code" :label="lang.displayName" :value="lang.code" />
      </el-select>
    </div>
  </div>
</template>

<script setup>
defineProps({
  channel: {
    type: String,
    default: 'Google',
  },
  sourceLang: {
    type: String,
    default: '',
  },
  targetLang: {
    type: String,
    default: '',
  },
  languageList: {
    type: Array,
    default: () => [],
  },
  channelDisabled: {
    type: Boolean,
    default: true,
  },
  channelLabel: {
    type: String,
    default: '通道',
  },
  sourceLabel: {
    type: String,
    default: '来源语言',
  },
  targetLabel: {
    type: String,
    default: '目标语言',
  },
  /** 来源语言是否展示「自动识别」（固定 value 为 auto） */
  includeSourceAuto: {
    type: Boolean,
    default: true,
  },
  /** 全局模式下整行禁用（除独立开关外由父级控制） */
  disabled: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits(['update:channel', 'update:sourceLang', 'update:targetLang']);
</script>

<style scoped>
.form-row {
  display: flex;
  gap: 10px;
  padding: 8px 0;
  width: 100%;
}

.compact-row {
  gap: 1px;
}

.form-col {
  flex: 1;
  min-width: 0;
}

.form-label {
  display: flex;
  align-items: center;
  font-size: 14px;
  color: #262626;
  text-align: left;
  margin-bottom: 8px;
}

.compact-label {
  font-size: 14px;
}

.form-col .el-select {
  width: 100%;
}

.compact-row .el-select :deep(.el-input__wrapper) {
  padding: 0 8px;
}

.compact-row .el-select :deep(.el-input__inner) {
  font-size: 12px;
}

.compact-row .el-select :deep(.el-select__selected-item),
.compact-row .el-select :deep(.el-select__placeholder) {
  font-size: 12px;
}
</style>
