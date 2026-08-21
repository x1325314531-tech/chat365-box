<template>
  <div class="group-management" v-loading="loading">
    <div class="group-manage-header">
      <el-button
        link
        class="back-btn"
        :icon="ArrowLeft"
        aria-label="返回"
        @click="$emit('back')"
      />
      <div class="header-title">群管理</div>
      <div class="header-placeholder"></div>
    </div>

    <div v-if="groupId" class="group-manage-content">
      <section class="group-section group-name-section">
        <div class="section-title">群名称</div>
        <div class="group-name">{{ groupName }}</div>
      </section>

      <section class="group-section members-section">
        <div class="section-row members-row">
          <div class="section-title">群成员</div>
          <button class="members-count" type="button">
            <span>{{ members.length }} 人</span>
            <el-icon><ArrowRight /></el-icon>
          </button>
        </div>
        <div class="member-grid">
          <div v-for="member in visibleMembers" :key="getMemberKey(member)" class="member-card">
            <div class="member-avatar">
              <img v-if="getMemberAvatar(member)" :src="getMemberAvatar(member)" alt="" />
              <el-icon v-else><UserFilled /></el-icon>
              <span v-if="isOwner(member)" class="owner-badge">群主</span>
            </div>
            <div class="member-name" :title="getMemberName(member)">{{ getMemberName(member) }}</div>
          </div>
        </div>
        <button
          v-if="showMemberToggle"
          type="button"
          class="member-toggle"
          @click="membersExpanded = !membersExpanded"
        >
          <span>{{ membersExpanded ? '收起' : '查看更多' }}</span>
          <el-icon :class="{ 'is-expanded': membersExpanded }"><ArrowDown /></el-icon>
        </button>
      </section>

      <section class="group-section detail-section">
        <div class="detail-row">
          <span>群公告</span>
          <div class="row-value row-link">
            <span class="announcement" :title="announcement">{{ announcement }}</span>
            <el-icon><ArrowRight /></el-icon>
          </div>
        </div>
        <div class="detail-row">
          <span>群ID</span>
          <span class="row-value group-code">{{ groupCode }}</span>
        </div>
        <div class="detail-row">
          <span>群头像</span>
          <div class="group-avatar">
            <img v-if="groupAvatar" :src="groupAvatar" alt="" />
            <el-icon v-else><UserFilled /></el-icon>
          </div>
        </div>
      </section>
    </div>

    <div v-else class="empty-state">请选择群聊</div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { ArrowDown, ArrowLeft, ArrowRight, UserFilled } from '@element-plus/icons-vue';
import { getGroupChatDetail } from '@/api/box/groupChat';

const props = defineProps({
  groupId: {
    type: [String, Number],
    default: '',
  },
  group: {
    type: Object,
    default: null,
  },
});

defineEmits(['back']);

const loading = ref(false);
const groupDetail = ref(null);
const membersExpanded = ref(false);
const MEMBER_COLLAPSED_LIMIT = 16;

const detail = computed(() => groupDetail.value || props.group || {});

const members = computed(() => {
  const item = detail.value || {};
  return item.members || item.memberList || item.groupMembers || item.groupMemberList ||
    item.users || item.userList || item.groupUserList || [];
});

const sortedMembers = computed(() => {
  return [...members.value].sort((a, b) => Number(isOwner(b)) - Number(isOwner(a)));
});

const showMemberToggle = computed(() => sortedMembers.value.length > MEMBER_COLLAPSED_LIMIT);

const visibleMembers = computed(() => {
  if (membersExpanded.value || !showMemberToggle.value) return sortedMembers.value;
  return sortedMembers.value.slice(0, MEMBER_COLLAPSED_LIMIT);
});

const groupName = computed(() => detail.value.groupName || detail.value.name || detail.value.title || props.group?.name || '--');
const groupCode = computed(() => detail.value.imGroupId || detail.value.groupCode || detail.value.groupId || props.groupId || '--');
const announcement = computed(() => detail.value.notice || detail.value.announcement || detail.value.groupNotice || '');
const groupAvatar = computed(() => detail.value.avatar || detail.value.avatarUrl || detail.value.logo ||
  detail.value.headImg || detail.value.groupAvatar || '');

const getMemberKey = (member) => member.id ?? member.userId ?? member.memberId ?? getMemberName(member);
const getMemberName = (member) => member.nickName || member.nickname || member.userName ||member.accountName||
  member.name || member.account || member.phone || '--';
const getMemberAvatar = (member) => member.avatar || member.avatarUrl || member.headImg || member.logo || '';
const isOwner = (member) => member?.role === 'Owner';

const loadDetail = async () => {
  if (!props.groupId) {
    groupDetail.value = null;
    return;
  }
  loading.value = true;
  try {
    const res = await getGroupChatDetail(props.groupId);
    groupDetail.value = res?.data || res || null;
  } catch (error) {
    console.error('获取群聊详情失败:', error);
    groupDetail.value = null;
  } finally {
    loading.value = false;
  }
};

watch(() => props.groupId, () => {
  membersExpanded.value = false;
  void loadDetail();
}, { immediate: true });
</script>

<style scoped>
.group-management {
  width: 300px;
  flex: 0 0 300px;
  height: 100%;
  background: #f5f6f9;
  border-right: 1px solid #ebeef5;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.group-manage-header {
  height: 52px;
  flex: 0 0 52px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12px;
  background: #fff;
  border-bottom: 1px solid #ebeef5;
}

.back-btn {
  width: 28px;
  height: 28px;
  color: #303133;
}

.header-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2329;
}

.header-placeholder {
  width: 28px;
}

.group-manage-content {
  flex: 1;
  overflow-y: auto;
}

.group-section {
  background: #fff;
  padding: 22px 20px;
  margin-bottom: 8px;
}

.group-name-section {
  padding-bottom: 16px;
}

.section-title {
  font-size: 14px;
  font-weight: 600;
  color: #111827;
}

.group-name {
  margin-top: 7px;
  color: #8b95a1;
  font-size: 14px;
  line-height: 20px;
  word-break: break-all;
}

.section-row,
.detail-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 32px;
}

.members-row {
  margin-bottom: 18px;
}

.members-count {
  border: 0;
  padding: 0;
  margin: 0;
  background: transparent;
  color: #111827;
  display: flex;
  align-items: center;
  gap: 2px;
  cursor: pointer;
  font-size: 14px;
}

.member-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px 8px;
}

.member-toggle {
  width: 100%;
  height: 30px;
  margin-top: 14px;
  padding: 0;
  border: 0;
  background: transparent;
  color: #409eff;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font-size: 13px;
  cursor: pointer;
}

.member-toggle :deep(.el-icon) {
  transition: transform 0.18s ease;
}

.member-toggle :deep(.el-icon.is-expanded) {
  transform: rotate(180deg);
}

.member-card {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.member-avatar,
.group-avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  background: #1273ff;
  overflow: hidden;
}

.member-avatar {
  width: 36px;
  height: 36px;
  border-radius: 4px;
  position: relative;
  overflow: visible;
}

.member-avatar img,
.group-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.member-avatar img {
  border-radius: 4px;
}

.member-avatar :deep(.el-icon) {
  font-size: 25px;
}

.owner-badge {
  position: absolute;
  top: -8px;
  left: -8px;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  height: 17px;
  padding: 0 5px;
  border-radius: 9px;
  background: #f5222d;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  line-height: 17px;
  white-space: nowrap;
  box-shadow: 0 0 0 2px #fff, 0 3px 8px rgba(245, 34, 45, 0.38);
}

.member-name {
  width: 100%;
  margin-top: 5px;
  color: #111827;
  font-size: 13px;
  line-height: 16px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}

.detail-section {
  padding-top: 14px;
  padding-bottom: 18px;
}

.detail-row {
  min-height: 54px;
  color: #111827;
  font-size: 14px;
  font-weight: 600;
}

.row-value {
  max-width: 176px;
  color: #111827;
  font-weight: 500;
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-link {
  display: flex;
  align-items: center;
  gap: 4px;
  color: #909399;
}

.announcement {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-code {
  letter-spacing: 0;
}

.group-avatar {
  width: 36px;
  height: 36px;
  border-radius: 4px;
  background: #4fc3f7;
}

.group-avatar :deep(.el-icon) {
  font-size: 22px;
}

.empty-state {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #909399;
  font-size: 14px;
}
</style>
