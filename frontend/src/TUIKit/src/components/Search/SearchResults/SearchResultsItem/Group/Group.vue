<!-- eslint-disable import/extensions -->
<template>
  <div :class="$style.SearchGroup" @click="handleClick">
    <div :class="$style['SearchGroup__avatar']">
      <Avatar :src="groupAvatarSrc" :alt="displayName" />
    </div>
    <div :class="$style['SearchGroup__info']">
      <div
        :class="$style['SearchGroup__name']"
        v-html="highlightText(groupInfo?.groupName || groupInfo?.groupID, keyword, $style['SearchGroup__highlight'])"
      ></div>
      <div
        v-if="groupInfo"
        :class="$style['SearchGroup__intro']"
        v-html="highlightText(groupInfo.introduction, keyword, $style['SearchGroup__highlight'])"
      ></div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import { SearchType } from '../../../../../types/search';
import type { ResultItemProps } from '../../../../../types/search';
import { Avatar, DEFAULT_GROUP_AVATAR_COMMON } from 'tuikit-atomicx-vue3/chat';
import { highlightText } from '../utils';

const props = defineProps<ResultItemProps<SearchType.GROUP>>();

const groupInfo = computed(() => props.data.groupInfo);
const displayName = computed(() => groupInfo.value?.groupName || groupInfo.value?.groupID || '');
const groupAvatarSrc = computed(() => groupInfo.value?.avatarURL || groupInfo.value?.groupAvatarURL || DEFAULT_GROUP_AVATAR_COMMON);

const handleClick = () => {
  props.onClick?.(props.data, SearchType.GROUP);
};
</script>

<style lang="scss" module>
@use './Group.scss';
</style>
