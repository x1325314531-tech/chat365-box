<template>
  <div class="performance-monitor-panel">
    <div class="performance-monitor-header">
      <div class="performance-monitor-header-info">
        <h2 class="performance-monitor-title">{{ t('quickItems.performance') }}</h2>
        <p class="performance-monitor-desc">监控本机 CPU 和内存负载</p>
      </div>
      <div class="performance-monitor-header-actions">
        <el-select
          v-model="selectedRefreshInterval"
          size="small"
          class="refresh-interval-select"
          @change="handleRefreshIntervalChange"
        >
          <el-option
            v-for="option in refreshIntervalOptions"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </el-select>
        <el-button size="small" plain :loading="loading" @click="handleManualRefresh">
          刷新数据
        </el-button>
        <el-button v-if="!isStandaloneMode" size="small" plain @click="handleOpenStandaloneWindow">
          独立窗口
        </el-button>
      </div>
    </div>

    <div class="summary-grid">
      <div class="summary-card summary-card-highlight">
        <div class="summary-card-label">内存</div>
        <div class="summary-compare-item">
          <div class="summary-card-value">系统 {{ formatPercent(hostSummary.usedMemoryPercent) }}</div>
          <div class="summary-bar">
            <div class="summary-bar-fill" :style="{ width: memoryBarWidth }"></div>
          </div>
          <div class="summary-card-desc">
            {{ systemMemoryTip }}。系统已用 {{ hostSummary.usedMemoryMb != null ? `${hostSummary.usedMemoryMb} MB` : '-' }}，
            可用 {{ hostSummary.freeMemoryMb != null ? `${hostSummary.freeMemoryMb} MB` : '-' }}，
            总计 {{ hostSummary.totalMemoryMb != null ? `${hostSummary.totalMemoryMb} MB` : '-' }}
          </div>
        </div>
        <div class="summary-compare-item">
          <div class="summary-card-value">本应用 {{ appMemoryPercentText }}</div>
          <div class="summary-bar app-bar">
            <div class="summary-bar-fill" :style="{ width: appMemoryBarWidth }"></div>
          </div>
          <div class="summary-card-desc">
            {{ appMemoryTip }}。所有会话占用 {{ performanceData.memoryOverview?.会话总占用内存 || '-' }}，占系统总内存 {{ appMemoryPercentText }}
          </div>
        </div>
      </div>

      <div class="summary-card">
        <div class="summary-card-label">CPU</div>
        <div class="summary-compare-item">
          <div class="summary-card-value">系统 {{ formatPercent(hostSummary.cpuPercent) }}</div>
          <div class="summary-bar cpu-bar">
            <div class="summary-bar-fill" :style="{ width: cpuBarWidth }"></div>
          </div>
          <div class="summary-card-desc">
          {{ systemCpuTip }}。CPU 采用短采样窗口估算，用来辅助判断是否处于瞬时高压状态
          </div>
        </div>
        <div class="summary-compare-item">
          <div class="summary-card-value">本应用 {{ appCpuPercentText }}</div>
          <div class="summary-bar app-cpu-bar">
            <div class="summary-bar-fill" :style="{ width: appCpuBarWidth }"></div>
          </div>
          <div class="summary-card-desc">
            {{ appCpuTip }}。所有会话占用 CPU {{ appCpuPercentText }}
          </div>
        </div>
      </div>
    </div>

    <div ref="sessionSectionRef" class="session-section">
      <div class="session-section-header">
        <div class="session-section-info">
          <h3 class="session-section-title">会话列表</h3>
          <p class="session-section-desc">{{ sessionSectionDesc }}</p>
        </div>
        <div class="session-section-actions">
          <el-button :disabled="!runningSessionCount" @click="handleBatchVisibility(true)" style="display: none;">  
            一键显示
          </el-button>
          <el-button :disabled="!runningSessionCount" @click="handleBatchVisibility(false)" style="display: none;" >
            一键隐藏
          </el-button>
          <el-button type="danger" plain :disabled="!runningSessionCount" @click="handleBatchDestroy">
            一键休眠
          </el-button>
          <el-button
            circle
            plain
            class="scroll-top-button"
            title="滚动到表格顶部"
            @click="scrollToSessionTable"
          >
            ↑
          </el-button>
        </div>
      </div>

      <el-table
        :data="sessionRows"
        :header-cell-style="{ textAlign: 'center' }"
        @sort-change="handleTableSortChange"
        scrollbar-always-on
        border
        stripe
        max-height="620"
        class="session-table"
      >
        <el-table-column prop="platform" label="平台" min-width="110" align="center" sortable="custom" />
        <el-table-column prop="cardId" label="会话ID" min-width="150" align="center" show-overflow-tooltip />
        <el-table-column prop="cardName" label="会话名称" min-width="140" align="center" show-overflow-tooltip />
        <el-table-column prop="url" label="链接" min-width="240" align="center" show-overflow-tooltip />
        <el-table-column prop="pid" label="线程ID" min-width="90" align="center" />
        <el-table-column label="是否可见" min-width="88" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="row.visible === true ? 'success' : 'info'">
              {{ row.visible === true ? '显示' : (row.visible === false ? '隐藏' : '-') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="是否活动" min-width="102" align="center"  style="display: none;"  >
          <template #default="{ row }">
            <el-tag size="small" :type="row.isActiveView ? 'success' : 'info'">
              {{ row.isActiveView ? '是' : '否' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="是否加载" min-width="92" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="row.isLoading ? 'warning' : 'info'">
              {{ row.isLoading ? '加载中' : '否' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="cpuPercent" label="CPU占用" min-width="106" sortable="custom">
          <template #default="{ row }">
            <span :class="{ 'metric-danger-text': isCpuDanger(row.cpuPercent) }">
              {{ formatPercent(row.cpuPercent) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column prop="workingSetMb" label="内存占用" min-width="100" sortable="custom">
          <template #default="{ row }">
            <span :class="{ 'metric-danger-text': isMemoryDanger(row.workingSetMb) }">
              {{ formatMb(row.workingSetMb) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column prop="peakWorkingSetMb" label="内存峰值" min-width="100" sortable="custom">
          <template #default="{ row }">
            {{ formatMb(row.peakWorkingSetMb) }}
          </template>
        </el-table-column>
 
        <el-table-column prop="risk" label="是否异常" min-width="100" align="center" sortable="custom">
          <template #default="{ row }">
            <el-tag size="small" :type="riskTagType(row.risk?.level)">
              {{ row.risk?.level || row.memoryNote?.是否异常 || '正常' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="说明" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <div class="metric-extra">
              <span>{{ row.risk?.summary || '-' }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="操作" fixed="right" min-width="105">
          <template #default="{ row }">
            <div class="row-actions">
              <el-button
                size="small"
                link
                :disabled="!row.actionEnabled?.show"
                @click="handleRowEnter(row)"
              >
                进入
              </el-button>
              <!-- <el-button
                size="small"
                link
                :disabled="!row.actionEnabled?.hide"
                @click="handleRowVisibility(row, false)"
              >
                隐藏
              </el-button> -->
              <el-button
                size="small"
                link
                type="danger"
                :disabled="!row.actionEnabled?.destroy"
                @click="handleRowDestroy(row)"
              >
                休眠
              </el-button>
            </div>
          </template>
        </el-table-column>
      </el-table>

      <div class="session-table-note">
        <div>1. 正在加载的会话，内存和CPU会偏高，属于正常现象。</div>
        <div>2. 已打开的会话，如不使用，建议休眠；休眠后，预计30-60秒后系统回收对应内存。</div>
        <div>3. 浏览器访问，可能因含有大量图片、视频、音频等资源或页面过长，导致内存偏高，请控制同时打开浏览器会话数量，不使用请休眠。</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import { ipc } from '@/utils/ipcRenderer';

const { t } = useI18n();

function readStandaloneFlag() {
  try {
    const currentUrl = typeof window !== 'undefined' ? window.location.href : '';
    if (!currentUrl) return false;
    return new URL(currentUrl).searchParams.get('standalone') === '1';
  } catch (_) {
    return false;
  }
}

const loading = ref(false);
const isStandaloneMode = computed(() => readStandaloneFlag());
const lastUpdatedAt = ref('');
const refreshIntervalOptions = [
  { label: '实时更新', value: 1500 },
  { label: ' 3秒更新', value: 3000 },
  { label: '10秒更新', value: 10000 },
  { label: '30秒更新', value: 30000 },
];
const selectedRefreshInterval = ref(10000);
const sortState = ref({
  prop: '',
  order: '',
});
const performanceData = ref({
  hostSummary: {},
  memoryOverview: {},
  topRisk: null,
  sessions: [],
  sessionsCount: 0,
  appSummary: {},
});

let refreshTimer = null;
let snapshotRequestPromise = null;
const sessionSectionRef = ref(null);

const hostSummary = computed(() => performanceData.value.hostSummary || {});
const sessionRows = computed(() => {
  const rows = (performanceData.value.sessions || []).filter(row => row?.pid != null);
  const { prop, order } = sortState.value;
  if (!prop || !order) return rows;

  const getSortValue = (row) => {
    if (prop === 'risk') return Number(row?.risk?.score || 0);
    const value = row?.[prop];
    const numberValue = Number(value);
    if (Number.isFinite(numberValue)) return numberValue;
    return String(value || '').toLowerCase();
  };

  const sortedRows = [...rows].sort((a, b) => {
    const aValue = getSortValue(a);
    const bValue = getSortValue(b);
    if (typeof aValue === 'string' || typeof bValue === 'string') {
      const stringResult = String(aValue).localeCompare(String(bValue), 'zh-CN');
      return order === 'ascending' ? stringResult : -stringResult;
    }
    const safeA = Number.isFinite(aValue) ? aValue : -Infinity;
    const safeB = Number.isFinite(bValue) ? bValue : -Infinity;
    return order === 'ascending' ? safeA - safeB : safeB - safeA;
  });
  return sortedRows;
});
const runningSessionCount = computed(() => sessionRows.value.filter(row => row.pid != null).length);
const appSummary = computed(() => performanceData.value.appSummary || {});
const lastUpdatedLabel = computed(() => lastUpdatedAt.value || '暂无');
const sessionSectionDesc = computed(() => (
  runningSessionCount.value > 0 ? `已打开${runningSessionCount.value}个会话` : '仅显示已打开会话'
));

const overallStatusText = computed(() => {
  const topRiskLevel = performanceData.value.topRisk?.risk?.level;
  if (!topRiskLevel || topRiskLevel === '正常') return '正常';
  return topRiskLevel;
});

const topRiskSummary = computed(() => {
  const topRisk = performanceData.value.topRisk;
  if (!topRisk) return '当前未发现明显高风险会话。';
  const reasonText = Array.isArray(topRisk.risk?.reasons) && topRisk.risk.reasons.length
    ? topRisk.risk.reasons.join('；')
    : '暂无明显异常';
  return `最高风险会话：${topRisk.platform || '-'} / ${topRisk.cardName || topRisk.cardId || '-'}，原因：${reasonText}。`;
});

const memoryBarWidth = computed(() => {
  const value = Number(hostSummary.value.usedMemoryPercent);
  return Number.isFinite(value) ? `${Math.min(Math.max(value, 0), 100)}%` : '0%';
});

const systemMemoryTip = computed(() => {
  const memoryPercent = Number(hostSummary.value.usedMemoryPercent);
  if (Number.isFinite(memoryPercent) && memoryPercent >= 98) {
    return '严重不足';
  }
  if (Number.isFinite(memoryPercent) && memoryPercent >= 90) {
    return '内存偏高';
  }
  if (Number.isFinite(memoryPercent) && memoryPercent >= 88) {
    return '内存紧张';
  } 
  if (Number.isFinite(memoryPercent) && memoryPercent >= 85) {
    return '状态良好';
  } 
  return '状态正常';
});

const cpuBarWidth = computed(() => {
  const value = Number(hostSummary.value.cpuPercent);
  return Number.isFinite(value) ? `${Math.min(Math.max(value, 0), 100)}%` : '0%';
});

const systemCpuTip = computed(() => {
  const cpuPercent = Number(hostSummary.value.cpuPercent);
  if (Number.isFinite(cpuPercent) && cpuPercent >= 98) {
    return '严重不足';
  }
  if (Number.isFinite(cpuPercent) && cpuPercent >= 90) {
    return 'CPU偏高';
  }
  if (Number.isFinite(cpuPercent) && cpuPercent >= 85) {
    return '状态良好';
  }
  return '状态正常';
});

const appMemoryBarWidth = computed(() => {
  const value = Number(appSummary.value.memoryPercent);
  return Number.isFinite(value) ? `${Math.min(Math.max(value, 0), 100)}%` : '0%';
});

const appCpuBarWidth = computed(() => {
  const value = Number(appSummary.value.cpuPercent);
  return Number.isFinite(value) ? `${Math.min(Math.max(value, 0), 100)}%` : '0%';
});

const appMemoryPercentText = computed(() => formatPercent(appSummary.value.memoryPercent));
const appCpuPercentText = computed(() => formatPercent(appSummary.value.cpuPercent));
const appMemoryTip = computed(() => {
  const memoryPercent = Number(appSummary.value.memoryPercent);
  const totalMemoryMb = Number(hostSummary.value.totalMemoryMb);
  if (Number.isFinite(totalMemoryMb) && totalMemoryMb <= 8 * 1024 && Number.isFinite(memoryPercent) && memoryPercent > 55) {
    return `内存偏高，建议升级相关硬件或控制会话数量`;
  }
  if (Number.isFinite(memoryPercent) && memoryPercent >= 65) {
    return `内存偏高，请休眠不使用的会话或重启应用`;
  }else if (Number.isFinite(memoryPercent) && memoryPercent >= 50) {
    return `内存紧张，建议休眠不使用的会话`;
  }else if (Number.isFinite(memoryPercent) && memoryPercent <30) {
    return `状态正常`;
  }
  return '状态良好';
});

const appCpuTip = computed(() => {
  const cpuPercent = Number(appSummary.value.cpuPercent);
  if (Number.isFinite(cpuPercent) && cpuPercent >= 50) {
      return `CPU偏高，请检查应用或休眠会话`;
  }else if (Number.isFinite(cpuPercent) && cpuPercent <30){
      return '状态正常';
  }
  return '状态良好';
});

function formatMb(value) {
  return value == null ? '-' : `${value} MB`;
}

function formatPercent(value) {
  return value == null ? '-' : `${value}%`;
}

function isCpuDanger(value) {
  return Number(value) >= 40;
}

function isMemoryDanger(value) {
  return Number(value) >= 700;
}

function lowerFirst(value) {
  const text = String(value || '');
  if (!text) return '';
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function formatUpdateTime(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return '暂无';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function riskTagType(level) {
  if (level === '高风险') return 'danger';
  if (level === '中风险' || level === '关注') return 'warning';
  if (level === '正常') return 'success';
  return 'info';
}

function handleTableSortChange({ prop, order }) {
  sortState.value = {
    prop: prop || '',
    order: order || '',
  };
}

function scrollToSessionTable() {
  sessionSectionRef.value?.scrollIntoView({
    behavior: 'smooth',
    block: 'start',
  });
}

function clearRefreshTimer() {
  if (refreshTimer) {
    window.clearInterval(refreshTimer);
    refreshTimer = null;
  }
}

function resetRefreshTimer() {
  clearRefreshTimer();
  refreshTimer = window.setInterval(() => {
    loadSnapshot();
  }, selectedRefreshInterval.value);
}

async function loadSnapshot(options = {}) {
  const { showSuccessTip = false, useButtonLoading = false } = options;
  if (!ipc) return;
  if (snapshotRequestPromise) {
    return snapshotRequestPromise;
  }
  if (useButtonLoading) loading.value = true;
  snapshotRequestPromise = (async () => {
    try {
      const res = await ipc.invoke('controller.cpuMemoryCtrl.getPerformanceMonitorSnapshot', {});
      if (!res?.status) {
        throw new Error(res?.message || '获取性能监控数据失败');
      }
      const data = res.data || {};
      performanceData.value = {
        ...data,
        sessions: Array.isArray(data.sessions) ? data.sessions : [],
        sessionsCount: Array.isArray(data.sessions) ? data.sessions.length : 0,
        hostSummary: data.hostSummary || {},
        memoryOverview: data.memoryOverview || {},
        topRisk: data.topRisk || null,
        appSummary: data.appSummary || {},
      };
      lastUpdatedAt.value = formatUpdateTime(data.timestamp);
      if (showSuccessTip) {
        ElMessage.success('性能数据已刷新');
      }
    } catch (error) {
      ElMessage.error(error?.message || '获取性能监控数据失败');
    } finally {
      if (useButtonLoading) loading.value = false;
      snapshotRequestPromise = null;
    }
  })();
  return snapshotRequestPromise;
}

async function handleManualRefresh() {
  await loadSnapshot({ showSuccessTip: true, useButtonLoading: true });
}

async function handleRefreshIntervalChange() {
  resetRefreshTimer();
  await loadSnapshot();
}

async function handleOpenStandaloneWindow() {
  try {
    const res = await ipc.invoke('controller.cpuMemoryCtrl.openPerformanceMonitorWindow', {});
    if (!res?.status) {
      throw new Error(res?.message || '打开独立窗口失败');
    }
    ElMessage.success('独立窗口已打开');
  } catch (error) {
    ElMessage.error(error?.message || '打开独立窗口失败');
  }
}

async function handleRowVisibility(row, visible) {
  try {
    const res = await ipc.invoke('controller.cpuMemoryCtrl.setSessionVisibility', {
      cardId: row.cardId,
      visible,
    });
    if (!res?.status) {
      throw new Error(res?.message || '操作失败');
    }
    ElMessage.success(visible ? '会话已显示' : '会话已隐藏');
    await loadSnapshot();
  } catch (error) {
    ElMessage.error(error?.message || '操作失败');
  }
}

async function handleRowEnter(row) {
  try {
    const res = await ipc.invoke('controller.window.setFrontendSelection', {
      platform: lowerFirst(row.platform),
      cardId: row.cardId,
    });
    if (!res?.status) {
      throw new Error(res?.message || '进入失败');
    }
    ElMessage.success('已进入对应会话');
  } catch (error) {
    ElMessage.error(error?.message || '进入失败');
  }
}

async function handleBatchVisibility(visible) {
  try {
    const res = await ipc.invoke('controller.cpuMemoryCtrl.batchSessionVisibility', { visible });
    if (!res?.status && !res?.data?.successCount) {
      throw new Error(res?.message || '批量操作失败');
    }
    ElMessage.success(visible ? '已执行一键显示' : '已执行一键隐藏');
    await loadSnapshot();
  } catch (error) {
    ElMessage.error(error?.message || '批量操作失败');
  }
}

async function handleRowDestroy(row) {
  try {
    await ElMessageBox.confirm(`确定休眠会话 ${row.cardName || row.cardId} 吗？`, '提示', {
      type: 'warning',
      confirmButtonText: '确定',
      cancelButtonText: '取消',
    });
    const res = await ipc.invoke('controller.cpuMemoryCtrl.batchDestroySessions', {
      cardIds: [row.cardId],
    });
    if (!res?.status && !res?.data?.successCount) {
      throw new Error(res?.message || '休眠失败');
    }
    ElMessage.success('会话已休眠');
    await loadSnapshot();
  } catch (error) {
    if (error === 'cancel') return;
    ElMessage.error(error?.message || '休眠失败');
  }
}

async function handleBatchDestroy() {
  try {
    await ElMessageBox.confirm('确定一键休眠当前所有运行中的会话吗？休眠后，预计30-60秒可以释放内存。', '提示', {
      type: 'warning',
      confirmButtonText: '确定',
      cancelButtonText: '取消',
    });
    const res = await ipc.invoke('controller.cpuMemoryCtrl.batchDestroySessions', {});
    if (!res?.status && !res?.data?.successCount) {
      throw new Error(res?.message || '一键休眠失败');
    }
    ElMessage.success('已执行一键休眠');
    await loadSnapshot();
  } catch (error) {
    if (error === 'cancel') return;
    ElMessage.error(error?.message || '一键休眠失败');
  }
}

onMounted(() => {
  loadSnapshot();
  resetRefreshTimer();
});

onUnmounted(() => {
  clearRefreshTimer();
});
</script>

<style scoped>
.performance-monitor-panel {
  min-height: 100%;
  box-sizing: border-box;
  padding: 24px;
  background: #f5f7fa;
}

.session-section {
  background: #fff;
  border-radius: 16px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);
}

.performance-monitor-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}

.performance-monitor-header-info {
  flex: 1;
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  text-align: left;
}

.performance-monitor-title {
  margin: 0;
  font-size: 20px;
  color: #333;
}

.performance-monitor-desc {
  margin: 0 0 0 8px;
  font-size: 13px;
  color: #909399;
}

.performance-monitor-header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.performance-monitor-header-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.refresh-interval-select {
  width: 100px;
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 20px;
}

.summary-card {
  min-height: 240px;
  padding: 20px;
  background: linear-gradient(135deg, rgba(241, 245, 249, 0.96), rgba(255, 255, 255, 0.98));
  border: 1px solid rgba(226, 232, 240, 0.9);
  border-radius: 16px;
  box-shadow: 0 8px 20px rgba(148, 163, 184, 0.08);
  text-align: left;
}

.summary-card-highlight {
  background: linear-gradient(135deg, rgba(240, 253, 244, 0.98), rgba(255, 255, 255, 0.98));
}

.summary-card-label {
  margin-bottom: 12px;
  font-size: 13px;
  color: #6b7280;
}

.summary-card-value {
  font-size: 26px;
  line-height: 1.35;
  font-weight: 700;
  color: #111827;
}

.summary-compare-item + .summary-compare-item {
  margin-top: 18px;
  padding-top: 18px;
  border-top: 1px dashed #dbe3ef;
}

.summary-card-desc {
  margin-top: 12px;
  font-size: 13px;
  line-height: 1.6;
  color: #6b7280;
}

.summary-bar {
  height: 8px;
  margin-top: 16px;
  overflow: hidden;
  background: #e5e7eb;
  border-radius: 999px;
}

.summary-bar-fill {
  height: 100%;
  background: linear-gradient(90deg, #22c55e, #84cc16);
  border-radius: inherit;
}

.cpu-bar .summary-bar-fill {
  background: linear-gradient(90deg, #3b82f6, #22c55e);
}

.app-bar .summary-bar-fill {
  background: linear-gradient(90deg, #10b981, #34d399);
}

.app-cpu-bar .summary-bar-fill {
  background: linear-gradient(90deg, #6366f1, #60a5fa);
}

.session-section {
  padding: 24px;
}

.session-section-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
}

.session-section-info {
  flex: 1;
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  text-align: left;
}

.session-section-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  color: #111827;
}

.session-section-desc {
  margin: 0 0 0 8px;
  font-size: 13px;
  color: #6b7280;
}

.session-section-actions {
  display: flex;
  gap: 6px;
}

.scroll-top-button {
  padding: 0;
  font-size: 18px;
  font-weight: 500;
}

.session-table :deep(.el-table__cell) {
  vertical-align: top;
}

.session-table :deep(.caret-wrapper) {
  position: relative;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 14px;
  margin-left: 2px;
  opacity: 0.72;
  transition: opacity 0.2s ease;
}

.session-table :deep(.ascending .caret-wrapper),
.session-table :deep(.descending .caret-wrapper),
.session-table :deep(th:hover .caret-wrapper) {
  opacity: 1;
}

.session-table :deep(.sort-caret) {
  border-width: 4px;
}

.session-table :deep(.sort-caret.ascending) {
  border-bottom-color: #9ca3af;
}

.session-table :deep(.sort-caret.descending) {
  border-top-color: #9ca3af;
}

.session-table :deep(.sort-caret.ascending) {
  top: -3px;
}

.session-table :deep(.sort-caret.descending) {
  bottom: -1px;
}

.session-table :deep(.ascending .sort-caret.ascending) {
  border-bottom-color: #409eff;
}

.session-table :deep(.descending .sort-caret.descending) {
  border-top-color: #409eff;
}

.session-table :deep(.el-scrollbar__bar.is-horizontal) {
  display: block;
  height: 8px;
  opacity: 1;
}

.session-table :deep(.el-scrollbar__bar.is-horizontal .el-scrollbar__thumb) {
  background-color: rgba(96, 98, 102, 0.5);
}

.metric-extra {
  display: flex;
  flex-direction: column;
  gap: 4px;
  line-height: 1.5;
  color: #4b5563;
}

.metric-danger-text {
  color: #f56c6c;
  font-weight: 600;
}

.session-table-note {
  margin-top: 12px;
  font-size: 13px;
  line-height: 1.8;
  color: #909399;
  text-align: left;
}

.row-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-wrap: wrap;
}

@media (max-width: 1024px) {
  .performance-monitor-header,
  .session-section-header {
    flex-direction: column;
    align-items: stretch;
  }

  .summary-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .session-section-actions,
  .performance-monitor-header-actions {
    flex-wrap: wrap;
  }
}
</style>
