<template>
  <div class="video-content">
    <video :src="msg.content" controls />
  </div>
</template>

<script setup>
defineProps({
  msg: { type: Object, required: true },
});
</script>

<style scoped>
.video-content video {
  max-width: 300px;
  border-radius: 4px;
}
</style>
