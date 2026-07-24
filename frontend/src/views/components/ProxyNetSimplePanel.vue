<template>
  <div class="proxy-net-simple">
    <div v-if="!hideRun" class="proxy-net-simple__actions">
      <el-button type="primary" :loading="loading" @click="$emit('run')">
        代理网络检测
      </el-button>
    </div>

    <div v-if="hasContent" class="proxy-net-simple__cards">
      <!-- ① 验证代理连接 -->
      <div class="simple-card" :class="cardClass(proxyStep.status)">
        <div class="simple-card__title">
          <span class="simple-card__icon" aria-hidden="true">
            <svg v-if="proxyStep.status === 'success'" viewBox="0 0 20 20" width="18" height="18">
              <circle cx="10" cy="10" r="9" fill="currentColor" opacity="0.15" />
              <path d="M5.5 10.2l2.8 2.8 6.2-6.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <svg v-else-if="proxyStep.status === 'failed'" viewBox="0 0 20 20" width="18" height="18">
              <circle cx="10" cy="10" r="9" fill="currentColor" opacity="0.15" />
              <path d="M6.5 6.5l7 7M13.5 6.5l-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </svg>
            <span v-else class="simple-card__dot" />
          </span>
          <span>{{ proxyTitleText }}</span>
        </div>
        <div class="simple-card__detail">{{ proxyDetailText }}</div>
      </div>

      <!-- ② 访问平台 -->
      <div class="simple-card" :class="cardClass(targetStep.status)">
        <div class="simple-card__title">
          <span class="simple-card__icon" aria-hidden="true">
            <svg v-if="targetStep.status === 'success'" viewBox="0 0 20 20" width="18" height="18">
              <circle cx="10" cy="10" r="9" fill="currentColor" opacity="0.15" />
              <path d="M5.5 10.2l2.8 2.8 6.2-6.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <svg v-else-if="targetStep.status === 'failed'" viewBox="0 0 20 20" width="18" height="18">
              <circle cx="10" cy="10" r="9" fill="currentColor" opacity="0.15" />
              <path d="M6.5 6.5l7 7M13.5 6.5l-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </svg>
            <span v-else class="simple-card__dot" />
          </span>
          <span>{{ targetTitleText }}</span>
        </div>
        <div class="simple-card__detail">{{ targetDetailText }}</div>
        <div v-if="targetStep.advice" class="simple-card__advice">{{ targetStep.advice }}</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  loading: { type: Boolean, default: false },
  started: { type: Boolean, default: false },
  result: { type: Object, default: null },
  platformLabel: { type: String, default: '' },
  /** 为 true 时不渲染「代理网络检测」按钮（由外层 before-actions 放置） */
  hideRun: { type: Boolean, default: false },
});

defineEmits(['run']);

const hasContent = computed(() => props.started || !!props.result);

const proxyStep = computed(() => props.result?.proxy || { status: 'pending', detail: '', exitIp: '', elapsedMs: 0 });
const targetStep = computed(() => props.result?.target || { status: 'pending', detail: '', advice: '', host: '', elapsedMs: 0 });

const proxyTitleText = computed(() => {
  const st = proxyStep.value.status;
  if (st === 'success') return '① 代理连接成功';
  if (st === 'failed') return '① 验证代理失败';
  return '① 验证代理连接';
});

const targetTitleText = computed(() => {
  const name = props.platformLabel || '目标站点';
  const st = targetStep.value.status;
  if (st === 'success') return `② 访问 ${name} 成功`;
  if (st === 'failed') return `② 访问 ${name} 失败`;
  return `② 访问 ${name}`;
});

const proxyDetailText = computed(() => {
  const s = proxyStep.value;
  if (s.status === 'running') return s.detail || '检测中…';
  if (s.status === 'success') {
    if (s.exitIp) return `出口 IP：${s.exitIp}（${s.elapsedMs || 0} ms）`;
    return s.detail || `公网可达（${s.elapsedMs || 0} ms）`;
  }
  if (s.status === 'failed') return s.detail || '代理连接失败';
  return s.detail || '等待中…';
});

const targetDetailText = computed(() => {
  const s = targetStep.value;
  if (s.status === 'running') return s.detail || '检测中…';
  if (s.status === 'success') {
    const host = s.host || '目标网址';
    return `可访问 ${host}（${s.elapsedMs || 0} ms）`;
  }
  if (s.status === 'failed') return s.detail || '无法访问该平台';
  if (s.status === 'skipped') return s.detail || '已跳过';
  return s.detail || '等待中…';
});

function cardClass(status) {
  const st = String(status || 'pending');
  return {
    'is-success': st === 'success',
    'is-failed': st === 'failed',
    'is-running': st === 'running',
    'is-pending': st === 'pending' || st === 'skipped',
  };
}
</script>

<style scoped>
.proxy-net-simple {
  width: 100%;
}

.proxy-net-simple__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.proxy-net-simple__cards {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.simple-card {
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid #e5ebe6;
  background: #f7faf8;
  color: #3d4f45;
}

.simple-card__title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.4;
}

.simple-card__icon {
  display: inline-flex;
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  color: inherit;
}

.simple-card__dot {
  width: 10px;
  height: 10px;
  margin: 4px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.35;
}

.simple-card__detail {
  margin-top: 6px;
  margin-left: 26px;
  font-size: 13px;
  line-height: 1.5;
  word-break: break-all;
}

.simple-card__advice {
  margin-top: 4px;
  margin-left: 26px;
  font-size: 12px;
  line-height: 1.5;
  color: #b45309;
}

.simple-card.is-success {
  background: #eaf7ef;
  border-color: #c6e6d0;
  color: #1b7a45;
}

.simple-card.is-failed {
  background: #fef2f2;
  border-color: #fecaca;
  color: #b91c1c;
}

.simple-card.is-running {
  background: #eef4ff;
  border-color: #d5e3f7;
  color: #1d4ed8;
}

.simple-card.is-pending {
  background: #f5f7f6;
  border-color: #e5ebe6;
  color: #6b7c72;
}
</style>
