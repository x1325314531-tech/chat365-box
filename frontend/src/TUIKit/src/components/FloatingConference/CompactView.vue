<template>
  <div
    class="compact-view"
    :class="{ 'is-speaking': isPrimarySpeaking }"
  >
    <!-- Primary stream: screen share > active speaker > remote video > self -->
    <RoomParticipantView
      v-if="primary"
      :key="primaryKey"
      class="compact-view__stream"
      :participant="primary.participant"
      :stream-type="primary.streamType"
      :fill-mode="primaryFillMode"
    />

    <!-- Avatar fallback when the primary camera is off (audio-only) -->
    <div v-if="showAvatar" class="compact-view__avatar">
      <span class="compact-view__avatar-ring" :class="{ 'is-speaking': isPrimarySpeaking }">
        <Avatar
          size="lg"
          :src="primary?.participant.avatarUrl"
          :user-id="primary?.participant.userId"
        />
      </span>
    </div>

    <!-- Top overlay: duration + participant count -->
    <div class="compact-view__top">
      <span class="compact-view__pill">{{ durationText }}</span>
      <span class="compact-view__pill">
        <IconUser class="compact-view__pill-icon" />
        {{ participantCount }}
      </span>
    </div>

    <!-- Bottom overlay: primary speaker name + mic / screen state -->
    <div v-if="primary" class="compact-view__bottom">
      <IconScreenOpen
        v-if="primary.streamType === VideoStreamType.Screen"
        class="compact-view__bottom-icon"
        size="14"
      />
      <template v-else>
        <IconMicOff
          v-if="isPrimaryMicOff"
          class="compact-view__bottom-icon"
          size="14"
        />
        <IconMicOn
          v-else
          class="compact-view__bottom-icon"
          size="14"
        />
      </template>
      <span class="compact-view__name">{{ primaryLabel }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue';
import {
  IconUser,
  IconMicOn,
  IconMicOff,
  IconScreenOpen,
} from '@tencentcloud/uikit-base-component-vue3';
import {
  RoomParticipantView,
  useRoomParticipantState,
  useRoomState,
  Avatar,
  VideoStreamType,
  FillMode,
  DeviceStatus,
} from 'tuikit-atomicx-vue3/room';
import type { RoomParticipant } from 'tuikit-atomicx-vue3/room';

interface PrimaryTarget {
  participant: RoomParticipant;
  streamType: VideoStreamType;
}

const { currentRoom } = useRoomState();
const {
  participantList,
  participantWithScreen,
  speakingUsers,
  localParticipant,
} = useRoomParticipantState();

/** The loudest currently-speaking user, or '' when silent. */
const activeSpeakerId = computed(() => {
  let maxVolume = 0;
  let userId = '';
  speakingUsers.value.forEach((volume, id) => {
    if (volume > maxVolume) {
      maxVolume = volume;
      userId = id;
    }
  });
  return maxVolume > 0 ? userId : '';
});

/**
 * Pick the single most relevant stream for the thumbnail, by priority:
 * screen share > active speaker > any remote camera > self > any participant.
 */
const primary = computed<PrimaryTarget | null>(() => {
  if (participantWithScreen.value) {
    return { participant: participantWithScreen.value, streamType: VideoStreamType.Screen };
  }

  const list = participantList.value;
  const selfId = localParticipant.value?.userId;

  if (activeSpeakerId.value) {
    const speaker = list.find(p => p.userId === activeSpeakerId.value);
    if (speaker) {
      return { participant: speaker, streamType: VideoStreamType.Camera };
    }
  }

  const remoteWithVideo = list.find(
    p => p.userId !== selfId && p.cameraStatus === DeviceStatus.On,
  );
  if (remoteWithVideo) {
    return { participant: remoteWithVideo, streamType: VideoStreamType.Camera };
  }

  if (localParticipant.value) {
    return { participant: localParticipant.value, streamType: VideoStreamType.Camera };
  }

  return list[0] ? { participant: list[0], streamType: VideoStreamType.Camera } : null;
});

const primaryKey = computed(
  () => (primary.value ? `${primary.value.participant.userId}_${primary.value.streamType}` : 'none'),
);

// Screen content should not be cropped; camera fills the thumbnail.
const primaryFillMode = computed(() =>
  primary.value?.streamType === VideoStreamType.Screen ? FillMode.Fit : FillMode.Fill,
);

const showAvatar = computed(
  () =>
    !!primary.value
    && primary.value.streamType === VideoStreamType.Camera
    && primary.value.participant.cameraStatus === DeviceStatus.Off,
);

const isPrimarySpeaking = computed(() => {
  if (!primary.value) {
    return false;
  }
  return (speakingUsers.value.get(primary.value.participant.userId) || 0) > 0;
});

const isPrimaryMicOff = computed(
  () => primary.value?.participant.microphoneStatus === DeviceStatus.Off,
);

const primaryLabel = computed(() => {
  const p = primary.value?.participant;
  if (!p) {
    return '';
  }
  return p.nameCard || p.userName || p.userId;
});

const participantCount = computed(
  () => currentRoom.value?.participantCount ?? participantList.value.length,
);

/** Meeting duration ticker. */
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;
const mountedAt = Date.now();

const startTimeMs = computed(() => {
  const createTime = currentRoom.value?.createTime;
  if (createTime && createTime > 0) {
    // createTime may be provided in seconds; normalize to milliseconds.
    return createTime < 1e12 ? createTime * 1000 : createTime;
  }
  return mountedAt;
});

const durationText = computed(() => {
  const totalSeconds = Math.max(0, Math.floor((now.value - startTimeMs.value) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
});

onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now();
  }, 1000);
});

onBeforeUnmount(() => {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
});
</script>

<style lang="scss" scoped>
.compact-view {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--bg-color-bubble-reciprocal);
  border-radius: inherit;

  // Speaking border overlay: sits above the video stream so it is not covered.
  &::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 5;
    border: 2px solid transparent;
    border-radius: inherit;
    pointer-events: none;
    transition: border-color 0.2s ease;
  }

  &.is-speaking::after {
    border-color: var(--uikit-color-green-5);
  }
}

.compact-view__stream {
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.compact-view__avatar {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-color-bubble-reciprocal);
  pointer-events: none;
}

.compact-view__avatar-ring {
  display: flex;
  padding: 3px;
  border-radius: 50%;
  border: 2px solid transparent;
  transition: border-color 0.2s ease;

  &.is-speaking {
    border-color: var(--uikit-color-green-5);
  }
}

.compact-view__top {
  position: absolute;
  top: 6px;
  left: 6px;
  right: 6px;
  display: flex;
  gap: 4px;
  pointer-events: none;
}

.compact-view__pill {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 18px;
  padding: 0 6px;
  font-size: 11px;
  line-height: 18px;
  color: var(--uikit-color-white-1);
  background: var(--uikit-color-black-5);
  border-radius: 9px;
}

.compact-view__pill-icon {
  width: 12px;
  height: 12px;
}

.compact-view__bottom {
  position: absolute;
  left: 6px;
  bottom: 6px;
  max-width: calc(100% - 12px);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 8px;
  color: var(--uikit-color-white-1);
  background: var(--uikit-color-black-5);
  border-radius: 10px;
  pointer-events: none;
}

.compact-view__bottom-icon {
  flex-shrink: 0;
}

.compact-view__name {
  overflow: hidden;
  font-size: 12px;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
