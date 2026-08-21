<template>
  <el-popover
    placement="left"
    trigger="click"
    :width="280"
    popper-class="msg-read-receipt-popover"
  >
    <template #reference>
      <div class="msg-read-receipt" :title="`${meta.readCount}${peopleReadText}`">
        <span class="read-count-circle" aria-hidden="true">{{ meta.readCount }}</span>
      </div>
    </template>
    <div class="read-receipt-panel">
      <div class="read-receipt-tabs">
        <div
          class="receipt-tab-item"
          :class="{ 'is-active': getReceiptTab(meta.key) === 'read' }"
          @click="setReceiptTab(meta.key, 'read')"
        >
          <span class="tab-count">{{ meta.readCount }}</span>
          <span class="tab-label">{{ readText }}</span>
        </div>
        <div
          class="receipt-tab-item"
          :class="{ 'is-active': getReceiptTab(meta.key) === 'unread' }"
          @click="setReceiptTab(meta.key, 'unread')"
        >
          <span class="tab-count">{{ meta.unreadCount }}</span>
          <span class="tab-label">{{ unreadText }}</span>
        </div>
      </div>
      <div class="read-receipt-list">
        <template v-if="getReceiptTab(meta.key) === 'read'">
          <div v-for="reader in meta.readAccounts" :key="reader.accountId" class="read-receipt-item">
            <span class="reader-avatar is-customer">{{ getReaderAvatarLabel(reader) }}</span>
            <span class="reader-name" :title="getReaderDisplayName(reader)">{{ getReaderDisplayName(reader) }}</span>
          </div>
          <div v-if="!meta.readAccounts.length" class="empty-receipt-hint">{{ noReadPeopleText }}</div>
        </template>
        <template v-else>
          <div v-for="reader in meta.unreadAccounts" :key="reader.accountId" class="read-receipt-item">
            <span class="reader-avatar is-customer">{{ getReaderAvatarLabel(reader) }}</span>
            <span class="reader-name" :title="getReaderDisplayName(reader)">{{ getReaderDisplayName(reader) }}</span>
          </div>
          <div v-if="!meta.unreadAccounts.length" class="empty-receipt-hint">{{ allReadText }}</div>
        </template>
      </div>
    </div>
  </el-popover>
</template>

<script setup>
defineProps({
  meta: { type: Object, required: true },
  getReceiptTab: { type: Function, required: true },
  setReceiptTab: { type: Function, required: true },
  getReaderAvatarLabel: { type: Function, required: true },
  getReaderDisplayName: { type: Function, required: true },
});

const readText = '\u5df2\u8bfb'; // 已读
const unreadText = '\u672a\u8bfb';   // 未读
const peopleReadText = '\u4eba\u5df2\u8bfb'; // 人已读
const noReadPeopleText = '\u6682\u65e0\u5df2\u8bfb\u4eba\u5458'; // 暂无已读人员
const allReadText = '\u6240\u6709\u4eba\u5df2\u8bfb'; // 所有人已读
</script>

<style scoped>
.msg-read-receipt {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-right: 10px;
  cursor: pointer;
  user-select: none;
  flex-shrink: 0;
}

.read-count-circle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  box-sizing: border-box;
  border-radius: 8px;
  background: #c8cdd6;
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
  transition: background-color 0.15s ease;
}

.msg-read-receipt:hover .read-count-circle {
  background: #a9b0bd;
}
</style>

<style>
.msg-read-receipt-popover.el-popover {
  padding: 12px 0 8px;
  border-radius: 8px;
}

.msg-read-receipt-popover .read-receipt-tabs {
  display: flex;
  align-items: center;
  border-bottom: 1px solid #f0f0f0;
  padding: 0 12px 10px;
  margin-bottom: 6px;
}

.msg-read-receipt-popover .receipt-tab-item {
  flex: 1;
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
  user-select: none;
  padding: 4px 0;
  position: relative;
  transition: color 0.2s ease;
}

.msg-read-receipt-popover .receipt-tab-item .tab-count {
  font-size: 18px;
  font-weight: 700;
  color: #8c8c8c;
  line-height: 1;
  transition: color 0.2s ease;
}

.msg-read-receipt-popover .receipt-tab-item .tab-label {
  font-size: 14px;
  font-weight: 500;
  color: #8c8c8c;
  line-height: 1;
  transition: color 0.2s ease;
}

.msg-read-receipt-popover .receipt-tab-item.is-active .tab-count,
.msg-read-receipt-popover .receipt-tab-item.is-active .tab-label {
  color: #1890ff;
}

.msg-read-receipt-popover .receipt-tab-item.is-active::after {
  content: '';
  position: absolute;
  bottom: -10px;
  left: 20%;
  width: 60%;
  height: 2px;
  background-color: #1890ff;
  border-radius: 1px;
}

.msg-read-receipt-popover .read-receipt-list {
  max-height: 260px;
  overflow-y: auto;
  padding: 0 4px;
}

.msg-read-receipt-popover .read-receipt-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 4px;
  transition: background-color 0.15s ease;
}

.msg-read-receipt-popover .read-receipt-item:hover {
  background-color: #f7f8fa;
}

.msg-read-receipt-popover .reader-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  flex-shrink: 0;
}

.msg-read-receipt-popover .reader-avatar.is-customer {
  background: #67c23a !important;
}

.msg-read-receipt-popover .reader-name {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  color: #1f2329;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.msg-read-receipt-popover .empty-receipt-hint {
  padding: 24px 0;
  text-align: center;
  font-size: 13px;
  color: #8c8c8c;
}
</style>
