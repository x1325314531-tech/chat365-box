<template>
  <div v-if="currentRoom?.roomId" class="floating-conference-h5">
    <ConferenceMainViewH5 />
  </div>
</template>

<script setup lang="ts">
import { ConferenceMainViewH5, conference, useRoomInvitationH5 } from '@tencentcloud/roomkit-web-vue3';
import { useRoomState } from 'tuikit-atomicx-vue3/room';

conference.setFeatureConfig({
  shareLink: '',
});

const { currentRoom } = useRoomState();

useRoomInvitationH5({
  onAcceptCall: (params) => {
    conference.joinRoom({ roomId: params.roomId });
  },
});
</script>

<style lang="scss" scoped>
.floating-conference-h5 {
  position: absolute;
  inset: 0;
  height: 100dvh;
  width: 100dvw;
  overflow: hidden;
}
</style>
