<template>
  <el-dialog
    title="翻译设置"
    :model-value="visible"
    width="400px"
    append-to-body
    @update:model-value="$emit('update:visible', $event)"
  >
    <el-form :model="translateSettingForm" label-width="100px" size="small">
      <el-form-item label="对方语言">
        <el-select
          v-model="translateSettingForm.targetLanguage"
          filterable
          style="width: 100%"
          @change="saveTranslateConfig"
        >
          <el-option
            v-for="item in languageOptions"
            :key="item.code"
            :label="item.displayName || item.name"
            :value="item.code"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="我方语言">
        <el-select
          v-model="translateSettingForm.sourceLanguage"
          filterable
          style="width: 100%"
          @change="saveTranslateConfig"
        >
          <el-option
            v-for="item in languageOptions"
            :key="item.code"
            :label="item.displayName || item.name"
            :value="item.code"
          />
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="$emit('update:visible', false)">取消</el-button>
      <el-button type="primary" @click="handleConfirmTranslateSetting">确定</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
defineProps({
  visible: { type: Boolean, default: false },
  translateSettingForm: { type: Object, required: true },
  languageOptions: { type: Array, default: () => [] },
  saveTranslateConfig: { type: Function, required: true },
  handleConfirmTranslateSetting: { type: Function, required: true },
});

defineEmits(['update:visible']);
</script>
