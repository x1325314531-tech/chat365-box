<template>
  <div class="proxy-net-check">
    <div v-if="!hideActions" class="proxy-net-check__actions">
      <slot name="before-actions" />
      <!-- 深度检测暂不对外：showDeepCheck=false 时隐藏按钮与结果面板，代码保留 -->
      <el-button
        v-if="showDeepCheck"
        type="primary"
        :loading="loading"
        @click="$emit('run')"
      >
        代理网络深度检测
      </el-button>
      <slot name="extra-actions" />
    </div>

    <slot name="after-actions" />

    <div v-if="showDeepCheck && hasContent" class="proxy-net-check__panel">
      <!-- 标题 + 基本信息 -->
      <div class="probe-head">
        <div class="probe-head__title">检测系统代理环境</div>
        <div class="probe-head__desc">
          左列 = 直通代理（gost 只走配置代理）；右列 = 系统代理再转配置代理。两列同时检测、互不干扰。
        </div>
        <div class="probe-head__info">
          <div class="info-row" v-if="proxyLabel">
            <span class="info-k">配置代理</span>
            <span class="info-v">{{ proxyLabel }}</span>
          </div>
          <div class="info-row">
            <span class="info-k">目标网址</span>
            <span class="info-v" :title="targetUrl || ''">{{ targetUrl ? shortUrl(targetUrl, 48) : '未指定（将跳过平台网址步骤）' }}</span>
          </div>
          <div class="info-row">
            <span class="info-k">系统代理</span>
            <span class="info-v" :title="systemProxyUrl || ''">
              {{ systemProxyUrl || (started ? '未检测到' : '—') }}
            </span>
          </div>
          <div class="info-row" v-if="authStep && authStep.status !== 'pending'">
            <span class="info-k">TCP直连</span>
            <span class="info-v" :class="`tone-${authStep.status}`">
              {{ authBrief }}
            </span>
          </div>
        </div>
      </div>

      <!-- 双列对照表：按行对齐，左右 1/2/3 同一行等高 -->
      <div class="probe-matrix">
        <div class="matrix-head-row">
          <div class="matrix-col__head">直通代理</div>
          <div class="matrix-col__head matrix-col__head--sys">系统代理</div>
        </div>
        <div
          v-for="row in matrixRows"
          :key="row.key"
          class="matrix-row"
        >
          <div
            class="matrix-cell"
            :class="[`is-${row.left.status}`, { 'is-current': row.left.id === currentStepId && row.left.status === 'running' }]"
          >
            <div class="matrix-cell__top">
              <span class="matrix-cell__step">{{ row.left.stepNo }}</span>
              <span class="matrix-cell__name">{{ row.left.name }}</span>
              <span class="matrix-cell__badge">{{ statusLabel(row.left.status) }}</span>
            </div>
            <div class="matrix-cell__detail">{{ row.left.detail || '等待中…' }}</div>
            <div v-if="row.left.time" class="matrix-cell__time">{{ row.left.time }}</div>
          </div>
          <div
            class="matrix-cell matrix-cell--right"
            :class="[`is-${row.right.status}`, { 'is-current': row.right.id === currentStepId && row.right.status === 'running' }]"
          >
            <div class="matrix-cell__top">
              <span class="matrix-cell__step">{{ row.right.stepNo }}</span>
              <span class="matrix-cell__name">{{ row.right.name }}</span>
              <span class="matrix-cell__badge">{{ statusLabel(row.right.status) }}</span>
            </div>
            <div class="matrix-cell__detail">{{ row.right.detail || '等待中…' }}</div>
            <div v-if="row.right.time" class="matrix-cell__time">{{ row.right.time }}</div>
          </div>
        </div>
      </div>

      <!-- 底部结果 -->
      <div
        class="probe-summary"
        :class="summary ? `is-${summary.level || 'info'}` : 'is-info'"
      >
        <div class="probe-summary__text">
          <template v-if="summaryLines.length">
            <div v-for="(line, idx) in summaryLines" :key="idx" class="probe-summary__line">{{ line }}</div>
          </template>
          <template v-else>
            {{ loading ? '检测进行中…' : '等待检测结果' }}
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  loading: { type: Boolean, default: false },
  steps: { type: Array, default: () => [] },
  summary: { type: Object, default: null },
  currentStepId: { type: String, default: '' },
  proxyLabel: { type: String, default: '' },
  targetUrl: { type: String, default: '' },
  systemProxyUrl: { type: String, default: '' },
  started: { type: Boolean, default: false },
  /** 为 false 时隐藏「代理网络深度检测」按钮与结果面板（代码保留） */
  showDeepCheck: { type: Boolean, default: true },
  /** 为 true 时不渲染本组件按钮栏（由外层独立排布按钮，避免与简易检测嵌套互相影响） */
  hideActions: { type: Boolean, default: false },
});

defineEmits(['run']);

const hasContent = computed(() => props.started || (props.steps && props.steps.length > 0) || props.summary);

const summaryLines = computed(() => {
  if (Array.isArray(props.summary?.lines) && props.summary.lines.length) {
    return props.summary.lines;
  }
  const headline = String(props.summary?.headline || '').trim();
  if (!headline) return [];
  return headline.split(/\n+/).map((s) => s.trim()).filter(Boolean);
});

const stepMap = computed(() => {
  const map = {};
  for (const s of props.steps || []) {
    map[s.id] = s;
  }
  return map;
});

const authStep = computed(() => stepMap.value['proxy.auth'] || null);

const authBrief = computed(() => {
  const s = authStep.value;
  if (!s) return '—';
  if (s.status === 'success') return '代理IP:端口 TCP 可达（可能含TUN路由）';
  if (s.status === 'running') return '检测中…';
  if (s.status === 'skipped') return '已跳过';
  if (s.status === 'failed') return shorten(s.detail || 'TCP 不可达', 44);
  return '—';
});

const leftCells = computed(() => [
  toCell('L1', 'local.direct', '1', '公网检测（无配置代理）'),
  toCell('L2', 'A.public', '2', 'gost→配置代理 + 公网'),
  toCell('L3', 'A.target', '3', 'gost→配置代理 + 平台网址'),
]);

const rightCells = computed(() => [
  toCell('R1', 'B.system', '1', '公网检测（仅系统代理）'),
  toCell('R2', 'B.public', '2', 'gost→系统代理→配置代理 + 公网'),
  toCell('R3', 'B.target', '3', 'gost→系统代理→配置代理 + 平台网址'),
]);

/** 左右按行配对，保证 1/2/3 水平对齐 */
const matrixRows = computed(() => {
  const left = leftCells.value;
  const right = rightCells.value;
  const len = Math.max(left.length, right.length);
  const rows = [];
  for (let i = 0; i < len; i += 1) {
    rows.push({
      key: `row-${i + 1}`,
      left: left[i] || toCell(`L${i + 1}`, '', String(i + 1), '—'),
      right: right[i] || toCell(`R${i + 1}`, '', String(i + 1), '—'),
    });
  }
  return rows;
});

function toCell(key, id, stepNo, name) {
  const s = stepMap.value[id] || { id, status: 'pending', detail: '', elapsedMs: 0 };
  return {
    key,
    id,
    stepNo,
    name,
    status: s.status || 'pending',
    detail: shorten(prettyDetail(s), 96),
    time: s.elapsedMs ? formatMs(s.elapsedMs) : '',
  };
}

function prettyDetail(step) {
  if (!step) return '';
  let text = String(step.detail || '');
  // 目标站 5xx：强调“链路通但服务异常”，避免误读为完全正常
  if (/HTTP\s*5\d\d/i.test(text) && step.status === 'success') {
    text = text.replace(/目标网址可达/, '已连通目标主机');
    text += '（服务端返回异常码）';
  }
  return text;
}

function shorten(text, max) {
  const s = String(text || '');
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1)}…`;
}

function statusLabel(status) {
  if (status === 'success') return '正常';
  if (status === 'failed') return '异常';
  if (status === 'running') return '检测中';
  if (status === 'skipped') return '跳过';
  return '待测';
}

function formatMs(ms) {
  const n = Number(ms) || 0;
  if (n < 1000) return `${n}ms`;
  return `${(n / 1000).toFixed(1)}s`;
}

function shortUrl(url, max = 42) {
  const s = String(url || '');
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1)}…`;
}
</script>

<style scoped>
.proxy-net-check {
  width: 100%;
}

.proxy-net-check__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.proxy-net-check__panel {
  margin-top: 12px;
  border: 1px solid #d9e2ec;
  border-radius: 10px;
  overflow: hidden;
  background: #fff;
}

.probe-head {
  padding: 12px 14px 10px;
  background: linear-gradient(180deg, #f3f8f4 0%, #eef6f0 100%);
  border-bottom: 1px solid #cfe3d4;
}

.probe-head__title {
  font-size: 14px;
  font-weight: 700;
  color: #1b4332;
  line-height: 1.4;
}

.probe-head__desc {
  margin-top: 4px;
  font-size: 12px;
  color: #52796f;
  line-height: 1.5;
}

.probe-head__info {
  margin-top: 8px;
  display: grid;
  gap: 4px;
}

.info-row {
  display: grid;
  grid-template-columns: 64px 1fr;
  gap: 8px;
  font-size: 12px;
  line-height: 1.45;
  align-items: start;
}

.info-k {
  color: #6b7c72;
  font-weight: 600;
}

.info-v {
  color: #243b2e;
  word-break: break-all;
}

.info-v.tone-success { color: #2d6a4f; }
.info-v.tone-failed { color: #b91c1c; }
.info-v.tone-running { color: #1d4ed8; }
.info-v.tone-skipped { color: #8a93a0; }

.probe-matrix {
  display: flex;
  flex-direction: column;
  border-bottom: 1px solid #e5ebf2;
}

.matrix-head-row,
.matrix-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  align-items: stretch;
}

.matrix-head-row > .matrix-col__head + .matrix-col__head,
.matrix-row > .matrix-cell + .matrix-cell {
  border-left: 1px solid #e5ebf2;
}

.matrix-col__head {
  padding: 8px 10px;
  font-size: 13px;
  font-weight: 700;
  text-align: center;
  color: #1e3a5f;
  background: #eef4ff;
  border-bottom: 1px solid #d5e3f7;
}

.matrix-col__head--sys {
  color: #1b4332;
  background: #eef8f1;
  border-bottom-color: #cfe3d4;
}

.matrix-cell {
  display: flex;
  flex-direction: column;
  padding: 9px 10px;
  border-bottom: 1px solid #eef2f6;
  min-height: 64px;
  min-width: 0;
  background: #fff;
  box-sizing: border-box;
}

.matrix-row:last-child .matrix-cell {
  border-bottom: 0;
}

.matrix-cell__top {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.matrix-cell__step {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 700;
  background: #e8edf3;
  color: #607080;
}

.matrix-cell__name {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  font-weight: 600;
  color: #2b3440;
  line-height: 1.35;
}

.matrix-cell__badge {
  flex: 0 0 auto;
  font-size: 11px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
  background: #eef1f5;
  color: #8a93a0;
}

.matrix-cell__detail {
  margin-top: 5px;
  margin-left: 24px;
  flex: 1;
  font-size: 12px;
  line-height: 1.45;
  color: #5b6b7c;
  word-break: break-word;
}

.matrix-cell__time {
  margin-top: 2px;
  margin-left: 24px;
  font-size: 11px;
  color: #9aa5b1;
}

.matrix-cell.is-success .matrix-cell__step,
.matrix-cell.is-success .matrix-cell__badge {
  background: #d8f3dc;
  color: #2d6a4f;
}

.matrix-cell.is-failed {
  background: #fffafa;
}

.matrix-cell.is-failed .matrix-cell__step,
.matrix-cell.is-failed .matrix-cell__badge {
  background: #ffd6d4;
  color: #c1121f;
}

.matrix-cell.is-running,
.matrix-cell.is-current {
  background: #f5f9ff;
}

.matrix-cell.is-running .matrix-cell__step,
.matrix-cell.is-running .matrix-cell__badge,
.matrix-cell.is-current .matrix-cell__step,
.matrix-cell.is-current .matrix-cell__badge {
  background: #d6e6ff;
  color: #1d4ed8;
  animation: pulse-soft 1.2s ease-in-out infinite;
}

.matrix-cell.is-skipped .matrix-cell__detail {
  color: #9aa5b1;
}

.probe-summary {
  padding: 10px 14px 12px;
  border-top: 1px solid #e5ebf2;
}

.probe-summary__text {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.55;
}

.probe-summary__line + .probe-summary__line {
  margin-top: 2px;
}

.probe-summary.is-success {
  background: #edf9f0;
  color: #1b4332;
}

.probe-summary.is-warning {
  background: #fff8e8;
  color: #7a4e00;
}

.probe-summary.is-error {
  background: #fff1f0;
  color: #8c1d18;
}

.probe-summary.is-info {
  background: #f7f9fc;
  color: #334155;
}

@keyframes pulse-soft {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.7; }
}

@media (max-width: 720px) {
  .matrix-head-row,
  .matrix-row {
    grid-template-columns: 1fr;
  }
  .matrix-head-row > .matrix-col__head + .matrix-col__head,
  .matrix-row > .matrix-cell + .matrix-cell {
    border-left: 0;
    border-top: 1px solid #e5ebf2;
  }
}
</style>
