<template>
  <div class="container" :class="{ 'is-placed-top': isPlacedTop }">
    <div class="left-div">
      <AsideCard
        ref="asideCardRef"
        title="X"
        @open-settings="handleOpenSettings"
        @layout-change="handleLayoutChange"
      />
    </div>
    <div class="right-div">
      <div class="main-row">
        <div class="content-area">
          <SessionSettings
            v-if="showSettings"
            :is-edit="isEditSettings"
            :card="currentSettingCard"
            platform="X"
            @confirm="handleSettingsConfirm"
            @cancel="handleSettingsCancel"
          />
          <el-empty v-else description="没有打开任何会话" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import AsideCard from '@/views/platform/AsideCard.vue';
import SessionSettings from '@/views/components/SessionSettings.vue';

const asideCardRef = ref(null);
const showSettings = ref(false);
const isEditSettings = ref(false);
const currentSettingCard = ref(null);
const isPlacedTop = ref(false);

const handleLayoutChange = (val) => {
  isPlacedTop.value = val;
};

const handleOpenSettings = (data) => {
  if (data) {
    isEditSettings.value = data.isEdit;
    currentSettingCard.value = data.card || null;
    showSettings.value = true;
    asideCardRef.value?.hideWindow();
  } else {
    showSettings.value = false;
    asideCardRef.value?.setActiveStatus();
  }
};

const handleSettingsConfirm = async (payload) => {
  showSettings.value = false;
  if (asideCardRef.value) {
    await asideCardRef.value.getAllSessions();
    if (payload?.isNew && payload.cardId) {
      asideCardRef.value.selectAndRefreshCard(payload.cardId);
    }
  }
};

const handleSettingsCancel = () => {
  showSettings.value = false;
  asideCardRef.value?.setActiveStatus();
};
</script>

<style scoped>
.container {
  display: flex;
  height: 100%;
}

.container.is-placed-top {
  flex-direction: column;
}

.left-div {
  flex-shrink: 0;
}

.right-div {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.main-row {
  flex: 1;
  min-height: 0;
  display: flex;
}

.content-area {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
