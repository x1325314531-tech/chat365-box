<template>
  <el-dialog
    title="修改备注"
    :model-value="visible"
    width="420px"
    append-to-body
    @update:model-value="$emit('update:visible', $event)"
  >
    <el-form :model="remarkForm" label-width="70px">
      <el-form-item label="备注">
        <el-input
          v-model="remarkForm.remark"
          maxlength="50"
          show-word-limit
          clearable
          placeholder="请输入备注"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <div class="dialog-footer">
        <el-button @click="$emit('update:visible', false)">取消</el-button>
        <el-button type="primary" :loading="remarkSaving" @click="$emit('submit')">确定</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup>
defineProps({
  visible: {
    type: Boolean,
    default: false,
  },
  remarkForm: {
    type: Object,
    required: true,
  },
  remarkSaving: {
    type: Boolean,
    default: false,
  },
});

defineEmits(['update:visible', 'submit']);
</script>
