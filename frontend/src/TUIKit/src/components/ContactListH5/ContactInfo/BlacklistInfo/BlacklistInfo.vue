<template>
  <div class="contact-blacklist-info">
    <div class="contact-blacklist-info__header">
      <div class="contact-blacklist-info__main-info">
        <div class="contact-blacklist-info__name">
          {{ displayName }}
        </div>
        <div class="contact-blacklist-info__id">
          {{ t('TUIContact.ID') }}：{{ profile?.userID }}
        </div>
      </div>
      <div class="contact-blacklist-info__avatar-wrap">
        <Avatar
          :src="profile?.avatarURL"
          :alt="displayName"
          :size="48"
        />
      </div>
    </div>

    <div class="contact-blacklist-info__rows">
      <div class="contact-blacklist-info__row">
        <div class="contact-blacklist-info__row-label">
          {{ t('TUIContact.Personal signature') }}
        </div>
        <div class="contact-blacklist-info__row-value">
          <span class="contact-blacklist-info__intro">
            {{ profile?.aboutMe || t('TUIContact.None') }}
          </span>
        </div>
      </div>
    </div>

    <div
      v-if="showActions"
      class="contact-blacklist-info__actions"
    >
      <TUIButton
        class="contact-blacklist-info__button--primary"
        type="primary"
        size="big"
        radius="round"
        @click="handleRemoveFromBlacklist"
      >
        {{ t('TUIContact.Remove from blacklist') }}
      </TUIButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useUIKit, TUIButton } from '@tencentcloud/uikit-base-component-vue3';
import { ContactStore } from 'tuikit-atomicx-vue3/chat';
import { Avatar } from 'tuikit-atomicx-vue3/chat';
import type { ContactInfo } from 'tuikit-atomicx-vue3/chat';
import type { BlacklistInfoProps } from '../../../../types';

const props = withDefaults(defineProps<BlacklistInfoProps>(), {
  showActions: true,
});

const emit = defineEmits<{
  removeFromBlacklist: [profile: ContactInfo];
  close: [];
}>();

const { t } = useUIKit();
const { removeFromBlacklist } = ContactStore();

const displayName = computed(() => props.profile?.nickname || props.profile?.userID);

const handleRemoveFromBlacklist = async () => {
  try {
    // Notify before awaiting: the store update unmounts this panel (the container switches to
    // another type or closes), and Vue drops `emit` once the instance is unmounted.
    emit('removeFromBlacklist', props.profile);
    await removeFromBlacklist(props.profile?.userID);
  } catch (err) {
    console.error('[BlacklistInfo removeFromBlacklist] error', err);
  }
};
</script>

<style scoped lang="scss">
@use './BlacklistInfo.scss';
</style>
