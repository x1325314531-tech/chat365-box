<script setup>
import { reactive, onMounted, onUnmounted, watch, ref, computed, nextTick } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { Refresh, Iphone } from '@element-plus/icons-vue';
import { ipc } from '@/utils/ipcRenderer';
import { post, get } from "@/utils/request";
import { nanoid } from 'nanoid';
import { ElMessage, ElNotification } from 'element-plus';
import Notification from '@/utils/notification';
import moment from 'moment-timezone';
import { BROWSER_QUICK_LINK_GROUPS } from '@/constants/browserQuickLinks';
import { isSessionPlatformPagePath } from '@/utils/platformMenuSettings';
import ProxyNetCheckDeepPanel from '@/views/components/ProxyNetCheckDeepPanel.vue';
import ProxyNetCheckSimplePanel from '@/views/components/ProxyNetCheckSimplePanel.vue';
const props = defineProps({
  card: {
    type: Object,
    default: null
  },
  platform: {
    type: String,
    required: true
  },
  isEdit: {
    type: Boolean,
    default: false
  }
});

const emit = defineEmits(['confirm', 'cancel']);
const { t } = useI18n();
//用来获取当前前端页面的路由信息（路径、参数等），不是会话网页的 URL。
const route = useRoute();

/** 会话设置展示期间禁止会话 WebView 弹出；关闭后须恢复（仅仍在会话平台页时；路径来自菜单配置并排除 liveChat） */
function isOnPlatformPage() {
  return isSessionPlatformPagePath(route.path);
}

function setSessionViewDisplayAllowed(allowed) {
  if (!ipc?.invoke) return Promise.resolve();
  return ipc
    .invoke('controller.window.setSessionViewDisplayAllowed', { allowed: !!allowed })
    .catch((err) => {
      console.warn('setSessionViewDisplayAllowed failed:', err);
    });
}

// 设置页一出现就关门闩，避免异步 loadURL 完成后盖住设置
setSessionViewDisplayAllowed(false);

const DEFAULT_LANGUAGE_CODES = ['en-US'];
const DEFAULT_LANGUAGE_CUSTOM = `自定义：${DEFAULT_LANGUAGE_CODES.join(', ')}`;
const LANGUAGE_DISPLAY_CODE_MAP = {
  '简体中文': 'zh-CN',
  '繁體中文': 'zh-TW',
  '中文': 'zh-CN',
  '英语': 'en',
  '英语 (美国)': 'en-US',
  '英文': 'en',
};
const LANGUAGE_CODE_DISPLAY_MAP = {
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  zh: '中文',
  en: '英语',
  'en-US': 'en-US',
  'en-GB': '英语 (英国)',
  ar: '阿拉伯语',
  bg: '保加利亚语',
  cs: '捷克语',
  da: '丹麦语',
  de: '德语',
  el: '希腊语',
  es: '西班牙语',
  fi: '芬兰语',
  fr: '法语',
  hi: '印地语',
  hu: '匈牙利语',
  id: '印尼语',
  it: '意大利语',
  ja: '日语',
  ko: '韩语',
  nl: '荷兰语',
  no: '挪威语',
  pl: '波兰语',
  pt: '葡萄牙语',
  ro: '罗马尼亚语',
  ru: '俄语',
  sv: '瑞典语',
  th: '泰语',
  tr: '土耳其语',
  uk: '乌克兰语',
  vi: '越南语',
};
const normalizeLanguageToken = (value) => String(value || '').trim();
const parseLanguageCustomCodes = (value) => {
  const text = normalizeLanguageToken(value);
  if (!text) return [...DEFAULT_LANGUAGE_CODES];
  const payload = text.includes(':') || text.includes('：')
    ? text.split(/[:：]/).pop()
    : text;
  const list = payload
    .split(/[,\uFF0C;\uFF1B\s]+/)
    .map(normalizeLanguageToken)
    .filter(Boolean);
  return list.length ? list : [...DEFAULT_LANGUAGE_CODES];
};
const resolveLanguageCode = (value) => {
  const text = normalizeLanguageToken(value);
  if (!text) return '';
  const matched = allLanguages.value.find((item) => item?.displayName === text || item?.code === text);
  return matched?.code || LANGUAGE_DISPLAY_CODE_MAP[text] || text;
};
const getLanguageDisplayName = (value) => {
  const code = resolveLanguageCode(value);
  const matched = allLanguages.value.find((item) => item?.code === code || item?.displayName === value);
  if (matched?.displayName) return matched.displayName;
  if (LANGUAGE_CODE_DISPLAY_MAP[code]) return LANGUAGE_CODE_DISPLAY_MAP[code];
  try {
    if (typeof Intl?.DisplayNames === 'function') {
      const displayNames = new Intl.DisplayNames(['zh-CN'], { type: 'language' });
      return displayNames.of(code) || value;
    }
  } catch (_) {}
  return value;
};
const buildLanguageCustomValue = (languages = []) => {
  const list = (Array.isArray(languages) && languages.length ? languages : DEFAULT_LANGUAGE_CODES)
    .map(resolveLanguageCode)
    .filter(Boolean);
  const unique = Array.from(new Set(list));
  return `自定义：${(unique.length ? unique : DEFAULT_LANGUAGE_CODES).join(', ')}`;
};
const normalizeLanguageCustomForSave = (value, languages = null) => {
  if (Array.isArray(languages)) return buildLanguageCustomValue(languages);
  const codes = parseLanguageCustomCodes(value);
  return buildLanguageCustomValue(codes);
};

const activeTab = ref('fingerprint');
const configForm = reactive({
  sessionId:'',
  cardId: '',
  name: '',
  fingerprintSwitch:  true,
  browser: t('session.config.browserChrome'),
  os: 'Windows',
  userAgent: '',
  webglMetadata: '自定义',
  webglVendor: '',
  webglRenderer: '',
  webgpu: '基于WebGL',
  webgpuCustom: '',
  webglImage: '噪音',
  webglImageCustom: '',
  webrtc: '替换',
  webrtcCustom: '',
  timezone: '基于IP',
  timezoneCustom: '',
  geolocation: '询问',
  geolocationCustom: true,
  geolocationLatitude: '',
  geolocationLongitude: '',
  geolocationAccuracy: '1000',
  language: '自定义',
  resolution: '自定义',
  resolutionWidth: '',
  resolutionHeight: '',
  cookie: '',
  // 新增指纹配置
  font: '自定义',
  fontCustom: '',
  canvas: '噪音',
  canvasCustom: '',
  audioContext: '噪音',
  audioContextCustom: '',
  mediaDevices: '噪音',
  mediaDevicesCustom: '',
  clientRects: '真实',
  clientRectsCustom: '',
  speechVoices: '隐私',
  speechVoicesCustom: '',
  cpuCores: '自定义',
  cpuCoresCustom: '2',
  memory: '自定义',
  memoryCustom: '2',
  doNotTrack: false,
  doNotTrackCustom: '',
  screen: '真实',
  screenCustom: '',
  Bluetooth :'真实',
  BluetoothCustom: '',
  battery: '隐私',
  batteryCustom: '',
  portScanProtection: true,
  portScanProtectionCustom: '',
  languages: [...DEFAULT_LANGUAGE_CODES],
  languageCustom: DEFAULT_LANGUAGE_CUSTOM,
  cookie:'',
  scanProCustom:'',
  // 代理配置
  proxyStatus: 'false',
  proxy: 'noProxy',
  host: '',
  port: '',
  username: '',
  password: '',
  platformUrl: '',
});
/** 代理智能填写（仅辅助输入，不入库） */
const proxySmartFill = ref('');
const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
const accountId = userInfo.accountId;
const isBrowserPlatform = computed(() => String(props.platform || '').toLowerCase() === 'browser');
const browserQuickLinkGroups = BROWSER_QUICK_LINK_GROUPS;
const timezoneList = ref([]);
/** 通道检测 IPC 世代：简易 / 深度 / 本地 各自独立，互不 stale 对方结果 */
const proxyNetSimpleEpoch = ref(0);
const proxyNetDeepEpoch = ref(0);
const localNetEpoch = ref(0);
const currentNetworkLoading = ref(false);
const networkCheckResultText = ref('');
const confirmSubmitting = ref(false);

/** 深度检测对外开关：false=隐藏入口与面板，代码保留；true=恢复 */
const SHOW_PROXY_NET_DEEP = false;

/** 代理网络深度检测（checkNetCtr.runProxyNetCheck） */
const proxyNetCheckLoading = ref(false);
const proxyNetCheckStarted = ref(false);
const proxyNetCheckSteps = ref([]);
const proxyNetCheckSummary = ref(null);
const proxyNetCheckCurrentId = ref('');
const proxyNetCheckProxyLabel = ref('');
const proxyNetCheckTargetUrl = ref('');
const proxyNetCheckSystemProxy = ref('');
const proxyNetCheckProbeId = ref('');
const CHECK_NET_PROGRESS_CHANNEL = 'check-net-progress';

/** C 端简易代理网络检测（两步，独立状态） */
const proxyNetSimpleLoading = ref(false);
const proxyNetSimpleStarted = ref(false);
const proxyNetSimpleResult = ref(null);
const proxyNetSimpleProbeId = ref('');
const CHECK_NET_SIMPLE_PROGRESS_CHANNEL = 'check-net-simple-progress';

const PLATFORM_LABEL_MAP = {
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  facebook: 'Facebook',
  messenger: 'Messenger',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  line: 'Line',
  x: 'X',
  twitter: 'X',
  zalo: 'Zalo',
  browser: 'Browser',
};
const proxyNetSimplePlatformLabel = computed(() => {
  const key = String(props.platform || '').trim().toLowerCase();
  if (PLATFORM_LABEL_MAP[key]) return PLATFORM_LABEL_MAP[key];
  if (!key) return '目标站点';
  return key.charAt(0).toUpperCase() + key.slice(1);
});

const addLanguageVisible = ref(false);
const languageSearchQuery = ref('');
const allLanguages = ref([]);
const selectedLanguagesInDialog = ref([]);

const fontDialogVisible = ref(false);
const fontSearchQuery = ref('');
const allFonts = ref([
  'Academy Engraved LET Fonts', 'ADTNumeric', 'Agave', 'Al Bayan', 'Al Nile', 'Al Tarikh', 'AlBayan', 'Aldhabi', 'American Typewriter', 'Andale Mono', 'Apple Color Emoji', 'Apple SD Gothic Neo', 'Arial', 'Arial Black', 'Arial Hebrew', 'Arial Narrow', 'Arial Rounded MT Bold', 'Arial Unicode MS', 'Avenir', 'Avenir Next', 'Avenir Next Condensed', 'Baskerville', 'Big Caslon', 'Bodoni 72', 'Bodoni 72 Oldstyle', 'Bodoni Ornaments', 'Bradley Hand', 'Brush Script MT', 'Chalkboard', 'Chalkboard SE', 'Chalkduster', 'Charter', 'Cochin', 'Comic Sans MS', 'Copperplate', 'Courier', 'Courier New', 'DIN Alternate', 'DIN Condensed', 'Didot', 'Emoji', 'Futura', 'Galvji', 'Geeza Pro', 'Geneva', 'Georgia', 'Gill Sans', 'Helvetica', 'Helvetica Neue', 'Herculanum', 'Hoefler Text', 'ITF Devanagari', 'Impact', 'InaiMathi', 'Iowan Old Style', 'Kailasa', 'Kannada MN', 'Kefa', 'Khmer MN', 'Kohinoor Bangla', 'Kohinoor Devanagari', 'Kohinoor Gujarati', 'Kohinoor Telugu', 'Lao MN', 'Lucida Grande', 'Luminari', 'Malayalam MN', 'Marion', 'Marker Felt', 'Menlo', 'Microsoft Sans Serif', 'Mishafi', 'Monaco', 'Myanmar MN', 'Noteworthy', 'Noto Sans Kannada', 'Noto Sans Myanmar', 'Noto Sans Oriya', 'Optima', 'Oriya MN', 'Palatino', 'Papyrus', 'Party LET', 'PingFang HK', 'PingFang SC', 'PingFang TC', 'PT Mono', 'PT Sans', 'PT Serif', 'Rockwell', 'Savoye LET', 'Segoe UI', 'Seravek', 'Shree Devanagari 714', 'SignPainter', 'Skia', 'Snell Roundhand', 'STHeiti', 'STIXGeneral', 'STIXIntegralsD', 'STIXIntegralsSm', 'STIXIntegralsUp', 'STIXNonUnicode', 'STIXSizeFiveSym', 'STIXSizeFourSym', 'STIXSizeOneSym', 'STIXSizeThreeSym', 'STIXSizeTwoSym', 'STIXVariants', 'Symbol', 'Tahoma', 'Tamil MN', 'Telugu MN', 'Thonburi', 'Times', 'Times New Roman', 'Trattatello', 'Trebuchet MS', 'Verdana', 'Waseem', 'Webdings', 'Wingdings'
]);
const selectedFontsInDialog = ref([]);
const cpuCoresOptions= ref([
  { 
  value: '2',
  label: t('session.options.cores', { n: 2 })
},
  { 
  value: '4',
  label: t('session.options.cores', { n: 4 })
},
  { 
  value: '6',
  label: t('session.options.cores', { n: 6 })
},
  { 
  value: '8',
  label: t('session.options.cores', { n: 8 })
},
  { 
  value: '12',
  label: t('session.options.cores', { n: 12 })
},
  { 
  value: '16',
  label: t('session.options.cores', { n: 16 })
},

])

const resolutionOptions = ref(['1920*1080', '1440*900', '1366*768', '1280*1024', '1280*720', '1024*768']);
const currentResolution = computed({
  get: () => (configForm.resolutionWidth && configForm.resolutionHeight) ? `${configForm.resolutionWidth}*${configForm.resolutionHeight}` : '',
  set: (val) => {
    if (val && val.includes('*')) {
      const [w, h] = val.split('*');
      configForm.resolutionWidth = w;
      configForm.resolutionHeight = h;
    }
  }
});
const memoryOptions =ref([
  { 
    label:'2GB',
    value:'2',
  },
    { 
    label:'4GB',
    value:'4',
  },
    { 
    label:'8GB',
    value:'8',
  },
    { 
    label:'16GB',
    value:'16',
    }
])
const filteredLanguages = computed(() => {
  if (!languageSearchQuery.value) return allLanguages.value;
  return allLanguages.value.filter(lang => 
    lang.displayName?.toLowerCase().includes(languageSearchQuery.value.toLowerCase()) || 
    lang.toLowerCase().includes(languageSearchQuery.value.toLowerCase())
  );
});

const filteredFonts = computed(() => {
  if (!fontSearchQuery.value) return allFonts.value;
  return allFonts.value.filter(font => 
    font.toLowerCase().includes(fontSearchQuery.value.toLowerCase())
  );
});

const initTimezoneList = () => {
  const names = moment.tz.names();
  const list = names.map(name => {
    const tz = moment.tz(name);
    const offsetMinutes = tz.utcOffset();
    const hours = Math.floor(Math.abs(offsetMinutes) / 60);
    const minutes = Math.abs(offsetMinutes) % 60;
    const sign = offsetMinutes >= 0 ? '+' : '-';
    let offsetLabel = sign + hours;
    if (minutes > 0) {
      offsetLabel += ':' + (minutes < 10 ? '0' + minutes : minutes);
    }
    return {
      label: `UTC(${offsetLabel}) ${name}`,
      value: name,
      offset: offsetMinutes
    };
  }).sort((a, b) => a.offset - b.offset);

  // 获取本地时区并置顶
  const localName = moment.tz.guess();
  const localTz = moment.tz(localName);
  const localOffsetMinutes = localTz.utcOffset();
  const localHours = Math.floor(Math.abs(localOffsetMinutes) / 60);
  const localMinutes = Math.abs(localOffsetMinutes) % 60;
  const localSign = localOffsetMinutes >= 0 ? '+' : '-';
  let localOffsetLabel = localSign + localHours;
  if (localMinutes > 0) {
    localOffsetLabel += ':' + (localMinutes < 10 ? '0' + localMinutes : localMinutes);
  }
  
  const localItem = {
    label: `UTC(${localOffsetLabel}) ${localName} (${t('session.config.timezoneReal')})`,
    value: localName,
    offset: localOffsetMinutes
  };

  timezoneList.value = [localItem, ...list];
};
const ipcApiRoute = {
  addSession: 'controller.window.addSession',
  updateCardPlatformUrl: 'controller.window.updateCardPlatformUrl',
  getConfigInfo: 'controller.window.getConfigInfo',
  addConfigInfo: 'controller.window.addConfigInfo',
  refreshSession: 'controller.window.refreshSession',
  getIPInfo: 'get-ip-info-backend',
  runFetchIpGeoByService: 'controller.window.runFetchIpGeoByService',
  runProxyNetCheck: 'controller.checkNetCtr.runProxyNetCheck',
  runProxyNetSimpleCheck: 'controller.checkNetCtr.runProxyNetSimpleCheck',
  detectFingerprint: 'controller.window.detectFingerprint',
  generateRandomDesktopUA: 'controller.fingerprintCtr.generateRandomDesktopUA',
  generateMobileBrowserUA: 'controller.fingerprintCtr.generateMobileBrowserUA',
  getBluetoothInfo: 'controller.window.getBluetoothInfo',
};

function invalidateProbeSession() {
  proxyNetSimpleEpoch.value += 1;
  proxyNetDeepEpoch.value += 1;
  localNetEpoch.value += 1;
}
function isSimpleProbeStale(epoch) {
  return epoch !== proxyNetSimpleEpoch.value;
}
function isDeepProbeStale(epoch) {
  return epoch !== proxyNetDeepEpoch.value;
}
function isLocalNetStale(epoch) {
  return epoch !== localNetEpoch.value;
}
function formatMultiLineIpGeoSuccess(res) {
  const ip = res && res.exitIp ? res.exitIp : '-';
  let geoPart = '未知';
  if (res && res.ipv6OnlyCountry) {
    geoPart = res.country || '未知';
  } else if (res) {
    const country = res.country || '';
    const region = res.region || '';
    const city = res.city || '';
    geoPart = [country, region, city].filter((s) => String(s).trim()).join(' ') || '未知';
  }
  const sec = res && res.elapsedSec != null ? res.elapsedSec : '0.0';
  const lineId = res && res.source ? String(res.source) : '未知';
  return `✅ 已获取出口IP【${ip}】【${geoPart}】（${lineId}线路，用时${sec}秒）`;
}
function isMultiLineTimeoutMessage(msg) {
  const s = String(msg || '').toLowerCase();
  return (
    s.includes('timeout') ||
    s.includes('etimedout') ||
    s.includes('timed out') ||
    s.includes('econnaborted') ||
    /超时/.test(String(msg || ''))
  );
}
function formatNetworkIpGeoFailure(res, kind) {
  const sec = res && res.elapsedSec != null ? res.elapsedSec : '0.0';
  const isTimeout = isMultiLineTimeoutMessage(res && res.message);
  if (kind === 'proxy') {
    const title = isTimeout
      ? `❌ 连接超时！用时${sec}秒！建议如下：`
      : `❌ 检测失败！用时${sec}秒！建议如下：`;
    return `${title}
1.请检查代理IP、协议、端口、账号、密码等是否正确，再重试。
2.如已开启VPN，请开启系统代理和虚拟网卡。
3.如已开启VPN，请确保VPN网络能访问代理IP，可尝试切换VPN节点，再重试。`;
  }
  const title = isTimeout
    ? `❌ 连接超时！用时${sec}秒！建议如下：`
    : `❌ 检测失败！用时${sec}秒！建议如下：`;
  return `${title}
1.请检查本机网络是否正常，再重试。
2.如已开启VPN，请开启系统代理和虚拟网卡。
3.如已开启VPN，可尝试切换VPN节点后再重试。`;
}

function resetProxyNetCheckUi() {
  proxyNetCheckLoading.value = false;
  proxyNetCheckStarted.value = false;
  proxyNetCheckSteps.value = [];
  proxyNetCheckSummary.value = null;
  proxyNetCheckCurrentId.value = '';
  proxyNetCheckProxyLabel.value = '';
  proxyNetCheckTargetUrl.value = '';
  proxyNetCheckSystemProxy.value = '';
  proxyNetCheckProbeId.value = '';
}

function resetProxyNetSimpleUi() {
  proxyNetSimpleLoading.value = false;
  proxyNetSimpleStarted.value = false;
  proxyNetSimpleResult.value = null;
  proxyNetSimpleProbeId.value = '';
}

function onCheckNetProgress(_event, payload = {}) {
  if (!payload || !proxyNetCheckProbeId.value) return;
  if (payload.probeId && payload.probeId !== proxyNetCheckProbeId.value) return;
  if (Array.isArray(payload.steps)) {
    proxyNetCheckSteps.value = payload.steps;
  }
  if (payload.currentStepId) {
    proxyNetCheckCurrentId.value = payload.currentStepId;
  }
  if (payload.proxyLabel) proxyNetCheckProxyLabel.value = payload.proxyLabel;
  if (payload.targetUrl != null) proxyNetCheckTargetUrl.value = payload.targetUrl || '';
  if (payload.systemProxyUrl != null) proxyNetCheckSystemProxy.value = payload.systemProxyUrl || '';
  if (payload.summary) proxyNetCheckSummary.value = payload.summary;
}

function onCheckNetSimpleProgress(_event, payload = {}) {
  if (!payload || !proxyNetSimpleProbeId.value) return;
  if (payload.probeId && payload.probeId !== proxyNetSimpleProbeId.value) return;
  if (payload.result) {
    proxyNetSimpleResult.value = payload.result;
  }
}

async function runProxyNetSimpleCheck() {
  const payload = buildMultiLineProxyPayloadFromForm();
  const check = validateMultiLineProxyPayload(payload);
  if (!check.ok) {
    ElMessage.warning(check.message);
    return;
  }

  configForm.proxyStatus = 'true';

  const epoch = proxyNetSimpleEpoch.value;
  const probeId = `simple-ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  proxyNetSimpleProbeId.value = probeId;
  proxyNetSimpleLoading.value = true;
  proxyNetSimpleStarted.value = true;
  proxyNetSimpleResult.value = {
    proxy: { status: 'running', detail: '检测中…', exitIp: '', elapsedMs: 0 },
    target: { status: 'pending', detail: '等待中…', advice: '', host: '', elapsedMs: 0 },
    platformLabel: proxyNetSimplePlatformLabel.value,
    targetUrl: '',
  };

  try {
    await nextTick();
    if (isSimpleProbeStale(epoch)) return;

    const res = await ipc.invoke(ipcApiRoute.runProxyNetSimpleCheck, {
      ...payload,
      proxyType: payload.proxy,
      platform: props.platform,
      cardId: configForm.cardId || props.card?.card_id || '',
      targetUrl: isBrowserPlatform.value ? normalizeBrowserUrl(configForm.platformUrl) : '',
      probeId,
      timeoutMs: 15000,
      targetTimeoutMs: 16000,
      targetRetries: 3,
    });

    if (isSimpleProbeStale(epoch)) return;

    if (res?.result) {
      proxyNetSimpleResult.value = res.result;
    }

    if (res && res.status === false && res.message) {
      ElMessage.warning(res.message);
    }
  } catch (e) {
    if (isSimpleProbeStale(epoch)) return;
    const reason = e && e.message ? e.message : String(e);
    proxyNetSimpleResult.value = {
      proxy: { status: 'failed', detail: `检测失败：${reason}`, exitIp: '', elapsedMs: 0 },
      target: { status: 'skipped', detail: '因检测异常而跳过', advice: '', host: '', elapsedMs: 0 },
      platformLabel: proxyNetSimplePlatformLabel.value,
      targetUrl: '',
    };
  } finally {
    if (!isSimpleProbeStale(epoch)) {
      proxyNetSimpleLoading.value = false;
    }
  }
}

async function runProxyNetCheck() {
  const payload = buildMultiLineProxyPayloadFromForm();
  const check = validateMultiLineProxyPayload(payload);
  if (!check.ok) {
    ElMessage.warning(check.message);
    return;
  }

  configForm.proxyStatus = 'true';

  const epoch = proxyNetDeepEpoch.value;
  const probeId = `ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  proxyNetCheckProbeId.value = probeId;
  proxyNetCheckLoading.value = true;
  proxyNetCheckStarted.value = true;
  proxyNetCheckSteps.value = [];
  proxyNetCheckSummary.value = null;
  proxyNetCheckCurrentId.value = '';
  proxyNetCheckProxyLabel.value = `${String(payload.proxy || '').toUpperCase()} ${payload.host}:${payload.port}`;
  proxyNetCheckTargetUrl.value = isBrowserPlatform.value
    ? normalizeBrowserUrl(configForm.platformUrl)
    : '';
  proxyNetCheckSystemProxy.value = '';

  try {
    await nextTick();
    if (isDeepProbeStale(epoch)) return;

    const res = await ipc.invoke(ipcApiRoute.runProxyNetCheck, {
      ...payload,
      proxyType: payload.proxy,
      platform: props.platform,
      cardId: configForm.cardId || props.card?.card_id || '',
      targetUrl: isBrowserPlatform.value ? normalizeBrowserUrl(configForm.platformUrl) : '',
      probeId,
      timeoutMs: 10000,
      targetTimeoutMs: 11000,
      targetRetries: 3,
    });

    if (isDeepProbeStale(epoch)) return;

    if (res?.steps) proxyNetCheckSteps.value = res.steps;
    if (res?.summary) proxyNetCheckSummary.value = res.summary;
    if (res?.targetUrl != null) proxyNetCheckTargetUrl.value = res.targetUrl || '';
    if (res?.systemProxyUrl != null) proxyNetCheckSystemProxy.value = res.systemProxyUrl || '';
    if (res?.proxyLabel) proxyNetCheckProxyLabel.value = res.proxyLabel;

    if (res && res.status === false && res.message) {
      ElMessage.warning(res.message);
    }
  } catch (e) {
    if (isDeepProbeStale(epoch)) return;
    const reason = e && e.message ? e.message : String(e);
    proxyNetCheckSummary.value = {
      level: 'error',
      headline: `检测失败：${reason}`,
      advice: ['请稍后重试；若持续失败，请检查本机网络与代理配置。'],
    };
  } finally {
    if (!isDeepProbeStale(epoch)) {
      proxyNetCheckLoading.value = false;
    }
  }
}

const normalizeBrowserUrl = (rawUrl) => {
  const value = String(rawUrl || '').trim();
  if (!value) return '';
  if (/^(https?:\/\/|file:\/\/|about:blank)/i.test(value)) return value;
  return `https://${value}`;
};

const extractBrowserMainHost = (rawUrl) => {
  const value = String(rawUrl || '').trim();
  if (!value) return '';
  try {
    const url = /^(https?:\/\/|file:\/\/|about:)/i.test(value)
      ? new URL(value)
      : new URL(`https://${value}`);
    return url.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return value
      .replace(/^https?:\/\//i, '')
      .split('/')[0]
      .split('?')[0]
      .split('#')[0]
      .replace(/^www\./i, '')
      .toLowerCase();
  }
};

const selectedBrowserQuickHost = ref('');
/** 用户是否手动改过会话名称；为 true 时 URL 变化不再自动改名称 */
const browserSessionNameManual = ref(false);
/** 程序正在写入名称，避免 v-model 回写误判为用户输入 */
let browserSessionNameProgrammatic = false;

const markBrowserSessionNameManual = () => {
  if (browserSessionNameProgrammatic) return;
  browserSessionNameManual.value = true;
};

const setBrowserSessionName = (name) => {
  browserSessionNameProgrammatic = true;
  configForm.name = name;
  nextTick(() => {
    browserSessionNameProgrammatic = false;
  });
};

const findBrowserQuickLinkByHost = (host) => {
  const normalizedHost = String(host || '').toLowerCase();
  if (!normalizedHost) return null;
  return browserQuickLinkGroups
    .flatMap((group) => group.links || [])
    .find((link) => {
      const linkHost = String(link.host || extractBrowserMainHost(link.url)).toLowerCase();
      return linkHost === normalizedHost;
    }) || null;
};

const applyBrowserSessionNameFromUrl = () => {
  if (!isBrowserPlatform.value || browserSessionNameManual.value) return;
  const currentHost = extractBrowserMainHost(configForm.platformUrl);
  if (!currentHost) return;
  const matched = findBrowserQuickLinkByHost(currentHost);
  if (matched?.name) {
    setBrowserSessionName(matched.name);
    return;
  }
  setBrowserSessionName(currentHost);
};

const syncBrowserSessionNameManualFlag = () => {
  if (!isBrowserPlatform.value) return;
  const host = extractBrowserMainHost(configForm.platformUrl);
  const savedName = String(configForm.name || '').trim();
  if (!savedName) {
    browserSessionNameManual.value = false;
    return;
  }
  if (host && savedName.toLowerCase() === host) {
    browserSessionNameManual.value = false;
    return;
  }
  const matched = findBrowserQuickLinkByHost(host);
  browserSessionNameManual.value = !(matched && savedName === matched.name);
};

const syncBrowserQuickLinkSelection = () => {
  if (!isBrowserPlatform.value) return;
  const currentHost = extractBrowserMainHost(configForm.platformUrl);
  if (!currentHost) {
    selectedBrowserQuickHost.value = '';
    return;
  }
  const allLinks = browserQuickLinkGroups.flatMap((group) => group.links || []);
  const matched = allLinks.find((link) => {
    const linkHost = String(link.host || extractBrowserMainHost(link.url)).toLowerCase();
    return linkHost === currentHost;
  });
  selectedBrowserQuickHost.value = matched
    ? String(matched.host || currentHost).toLowerCase()
    : '';
};

const isBrowserQuickLinkSelected = (link) => {
  if (!selectedBrowserQuickHost.value || !link) return false;
  const linkHost = String(link.host || extractBrowserMainHost(link.url)).toLowerCase();
  return linkHost === selectedBrowserQuickHost.value.toLowerCase();
};

const pickBrowserQuickUrl = (link) => {
  const item = typeof link === 'string' ? { url: link, name: '', host: '' } : link;
  configForm.platformUrl = String(item?.url || '').trim();
  browserSessionNameManual.value = false;
  selectedBrowserQuickHost.value = String(
    item?.host || extractBrowserMainHost(item?.url)
  ).toLowerCase();
  const displayName = item?.name;
  if (displayName) setBrowserSessionName(displayName);
};

watch(
  () => configForm.platformUrl,
  () => {
    if (!isBrowserPlatform.value) return;
    // New condition: only auto-update name if it's a new session OR the current name starts with 'chat_'
    // AND the user has not manually set the session name
    const shouldAutoUpdateName =
      (!props.isEdit || String(configForm.name || '').startsWith('chat_')) && !browserSessionNameManual.value;

    if (shouldAutoUpdateName) {
      syncBrowserQuickLinkSelection();
      applyBrowserSessionNameFromUrl();
    }
  }
);

/** 智能填写：主机（IPv4 / 域名） */
const PROXY_SMART_FILL_HOST_RE =
  /^(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)$|^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$|^localhost$/i;

/** 智能填写：协议别名 -> 表单 proxy 值 */
const PROXY_SMART_FILL_PROTOCOL_MAP = {
  http: 'http',
  https: 'https',
  socks5: 'socks5',
  socks: 'socks5',
  socket5: 'socks5',
};

/** 按 : @ , 空格拆分；先提取协议，再识别主机 / 端口 / 账号 / 密码 */
function parseProxySmartFill(text) {
  const line = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  if (!line) return null;

  let parts = line.split(/[:：@,，\s]+/).filter(Boolean);
  if (!parts.length) return null;

  let proxy = '';
  const protocolIdx = parts.findIndex((p) => PROXY_SMART_FILL_PROTOCOL_MAP[String(p).toLowerCase()]);
  if (protocolIdx >= 0) {
    proxy = PROXY_SMART_FILL_PROTOCOL_MAP[String(parts[protocolIdx]).toLowerCase()];
    parts = parts.filter((_, i) => i !== protocolIdx);
  }

  if (parts.length < 2) return proxy ? { proxy, host: '', port: '', username: '', password: '' } : null;

  const hostIdx = parts.findIndex((p) => PROXY_SMART_FILL_HOST_RE.test(p));
  if (hostIdx < 0) return proxy ? { proxy, host: '', port: '', username: '', password: '' } : null;

  const portIdx = parts.findIndex((p) => /^\d+$/.test(p));
  const used = new Set([hostIdx]);
  if (portIdx >= 0) used.add(portIdx);

  const remaining = parts.filter((_, i) => !used.has(i));
  return {
    proxy,
    host: parts[hostIdx],
    port: portIdx >= 0 ? parts[portIdx] : '',
    username: remaining[0] || '',
    password: remaining[1] || '',
  };
}

function onProxySmartFillBlur() {
  const parsed = parseProxySmartFill(proxySmartFill.value);
  if (!parsed) return;
  if (parsed.proxy) configForm.proxy = parsed.proxy;
  if (parsed.host) configForm.host = parsed.host;
  if (parsed.port) configForm.port = parsed.port;
  // 仅在识别到账号/密码组时覆盖（2 组格式不改动原用户名密码）
  if (parsed.username) configForm.username = parsed.username;
  if (parsed.password) configForm.password = parsed.password;
}

/** 「多线路(本地)」专用：强制走代理通道，参数来自本页代理区（与代理开关无关） */
function buildMultiLineProxyPayloadFromForm() {
  const pType = String(configForm.proxy || 'noProxy').trim().toLowerCase() || 'noProxy';
  return {
    forceProxy: true,
    proxy: pType,
    host: String(configForm.host ?? '').trim(),
    port: String(configForm.port ?? '').trim(),
    username: String(configForm.username ?? '').trim(),
    password: String(configForm.password ?? ''),
  };
}

/** 多线路必须：协议非 No Proxy，且主机、端口有效 */
function validateMultiLineProxyPayload(payload) {
  const pType = String(payload.proxy || 'noProxy').toLowerCase();
  if (pType === 'noproxy') {
    return {
      ok: false,
      message: '代理通道检测，请先选择 HTTP / HTTPS / SOCKS5，并填写主机与端口',
    };
  }
  const h = payload.host;
  const pt = parseInt(String(payload.port || '').trim(), 10);
  if (!h || Number.isNaN(pt)) {
    return {
      ok: false,
      message: '「代理网络检测」须填写有效的主机与端口',
    };
  }
  return { ok: true };
}

async function runMultiLineIpGeo() {
  return runProxyNetCheck();
}
async function runCurrentNetworkInfo() {
  const epoch = localNetEpoch.value;
  currentNetworkLoading.value = true;
  networkCheckResultText.value =
    '⌛ 直通本地网络， 请耐心等待…';
  try {
    await nextTick();
    if (isLocalNetStale(epoch)) {
      return;
    }
    const res = await ipc.invoke(ipcApiRoute.runFetchIpGeoByService, { forceDirect: true });
    if (isLocalNetStale(epoch)) {
      return;
    }
    if (res && res.status === true) {
      networkCheckResultText.value = formatMultiLineIpGeoSuccess(res);
      return;
    }
    networkCheckResultText.value = formatNetworkIpGeoFailure(res, 'direct');
  } catch (e) {
    if (isLocalNetStale(epoch)) {
      return;
    }
    const reason = e && e.message ? e.message : String(e);
    networkCheckResultText.value = formatNetworkIpGeoFailure(
      { message: reason, elapsedSec: '0.0' },
      'direct',
    );
  } finally {
    if (!isLocalNetStale(epoch)) {
      currentNetworkLoading.value = false;
    }
  }
}

const currentOS = ref('');
const detectOS = () => {
  const ua = navigator.userAgent;
  if (ua.indexOf('Win') !== -1) currentOS.value = 'Windows';
  else if (ua.indexOf('Mac') !== -1) currentOS.value = 'macOS';
  else currentOS.value = 'Windows'; // Default fallback
};

const getWebGLInfo = () => {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
  if (gl) {
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      vendor: debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : 'Unknown Vendor',
      renderer: debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : 'Unknown Renderer'
    };
  }
  return { vendor: 'Unavailable', renderer: 'Unavailable' };
};

const getWebGPUInfo = async () => {
  if (!navigator.gpu) return 'Unavailable';
  try {
    // 尝试高性能适配器
    let adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) {
      // 降级尝试默认适配器
      adapter = await navigator.gpu.requestAdapter();
    }
    
    if (!adapter) {
      // 极速模式/降级尝试（软件适配器）
      adapter = await navigator.gpu.requestAdapter({ forceFallbackAdapter: true });
    }
    
    if (!adapter) return 'No WebGPU Adapter found';
    
    let info = adapter.info;
    if (!info && typeof adapter.requestAdapterInfo === 'function') {
      info = await adapter.requestAdapterInfo();
    }
    
    if (!info) return 'WebGPU Adapter (Info Protected)';
    
    const parts = [];
    if (info.vendor) parts.push(info.vendor);
    if (info.architecture) parts.push(info.architecture);
    if (info.description) parts.push(info.description);
    else if (info.device) parts.push(info.device);
    if (info.driver) parts.push(info.driver);
      console.log('parts', parts.join(''));
    return parts.length > 0 ? parts.join(' ') : 'WebGPU Adapter Detected';
  } catch (e) {
    console.error('WebGPU detection error:', e);
    return 'Error detecting WebGPU';
  }
};

const getWebRTCIP = () => {
  return new Promise((resolve) => {
    const pc = new RTCPeerConnection({ iceServers: [] });
    pc.createDataChannel('');
    pc.createOffer().then(offer => pc.setLocalDescription(offer));
    pc.onicecandidate = (ice) => {
      if (!ice || !ice.candidate || !ice.candidate.candidate) {
        resolve('Unknown IP');
        pc.close();
        return;
      }
      const ip = /([0-9]{1,3}(\.[0-9]{1,3}){3}|[a-f0-9]{1,4}(:[a-f0-9]{1,4}){7})/.exec(ice.candidate.candidate)?.[1];
      resolve(ip || 'Unknown IP');
      pc.close();
    };
    // Timeout fallback
    setTimeout(() => {
        resolve('Detection Timeout');
        pc.close();
    }, 2000);
  });
};

const getIPTimezone = async () => {
  try {
    const res = await ipc.invoke(ipcApiRoute.getIPInfo, {});
    console.log('RES', res);
    
    if (res.status && res.data && res.data.timezone) {
      const tzName = res.data.timezone;
      const hourOffset = moment.tz(tzName).utcOffset() / 60;
      const sign = hourOffset >= 0 ? '+' : '';
      return `UTC(${sign}${hourOffset}) ${tzName}`;
    }
    return 'Unknown IP Timezone';
  } catch (e) {
    console.error('Fetch IP timezone (IPC) failed:', e);
    return 'Detection Failed';
  }
};

const getIPGeolocation = async () => {
  try {
    const res = await ipc.invoke(ipcApiRoute.getIPInfo, {});
    if (res.status && res.data && res.data.latitude && res.data.longitude) {
      return {
        latitude: res.data.latitude.toString(),
        longitude: res.data.longitude.toString(),
        accuracy: '1000' // Default accuracy
      };
    }
    return null;
  } catch (e) {
    console.error('Fetch IP geolocation (IPC) failed:', e);
    return null;
  }
};

const getIPLanguage = async () => {
  try {
    const res = await ipc.invoke(ipcApiRoute.getIPInfo, {});
    if (res.status && res.data) {
      // ipwho.is returns a string of languages like "English, Spanish"
      // or we can use country_code to map
      console.log('languages', res );
      const country = res.data.country || 'Unknown';
      const languages = res.data.languages || '';
      console.log('Fetch IP language (IPC) failed:', country, languages );
      return {
        display: t('session.config.languageIP', { country, langs: languages }),
        list: languages.split(',').map(l => l.trim()).filter(l => l)
      };
    }
    return { display: t('session.config.languageUnknown'), list: [] };
  } catch (e) {
    console.error('Fetch IP language (IPC) failed:', e);
    return { display: t('session.config.languageFailed'), list: [] };
  }
};

const generateRandomUA = async () => {
  try {
    const res = await ipc.invoke(ipcApiRoute.generateRandomDesktopUA, { os: configForm.os });
    if (res?.status && res.ua) {
      configForm.userAgent = res.ua;
    }
  } catch (error) {
    console.error('generateRandomDesktopUA IPC failed:', error);
  }
};

const generateMobileUA = async () => {
  try {
    const res = await ipc.invoke(ipcApiRoute.generateMobileBrowserUA);
    if (res?.status && res.ua) {
      configForm.userAgent = res.ua;
    }
  } catch (error) {
    console.error('generateMobileBrowserUA IPC failed:', error);
  }
};

const toBoolean = (value, fallback = false) => {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  return fallback;
};

const hasConfigPayload = (data) => !!(data && typeof data === 'object' && Object.keys(data).length > 0);

const applyCardConfigToForm = (configData = {}) => {
  if (!hasConfigPayload(configData)) return false;

  configForm.proxyStatus = configData.proxy_status || 'false';
  configForm.proxy = configData.proxy_type || 'noProxy';
  configForm.host = configData.proxy_host || '';
  configForm.port = configData.proxy_port || '';
  configForm.username = configData.proxy_username || '';
  configForm.password = configData.proxy_password || '';

  configForm.fingerprintSwitch = toBoolean(configData.fingerprint_switch, true);
  configForm.browser = configData.browser || t('session.config.browserChrome');
  configForm.os = configData.os || 'Windows';
  configForm.userAgent = configData.user_agent || '';

  configForm.webglMetadata = configData.webgl_metadata || '自定义';
  configForm.webglVendor = configData.webgl_vendor || '';
  configForm.webglRenderer = configData.webgl_renderer || '';
  configForm.webgpu = configData.webgpu || '基于WebGL';
  configForm.webgpuCustom = configData.webgpu_custom || '';
  configForm.webglImage = configData.webgl_image || '噪音';
  configForm.webglImageCustom = configData.webgl_image_custom || '';

  configForm.webrtc = configData.webrtc || '替换';
  configForm.webrtcCustom = configData.webrtc_custom || '';

  configForm.timezone = configData.timezone || '基于IP';
  configForm.timezoneCustom = configData.timezone_custom || '';

  configForm.geolocation = configData.geolocation || '询问';
  configForm.geolocationCustom = toBoolean(configData.geolocation_custom, true);
  configForm.geolocationLatitude = configData.geolocation_latitude || '';
  configForm.geolocationLongitude = configData.geolocation_longitude || '';
  configForm.geolocationAccuracy = configData.geolocation_accuracy || '1000';

  configForm.language = configData.language || '自定义';
  configForm.languageCustom = normalizeLanguageCustomForSave(configData.language_custom);
  configForm.languages = parseLanguageCustomCodes(configForm.languageCustom);

  configForm.resolution = configData.resolution || '自定义';
  configForm.resolutionWidth = configData.resolution_width || '';
  configForm.resolutionHeight = configData.resolution_height || '';

  configForm.cookie = configData.cookie || '';

  configForm.font = configData.font || '自定义';
  configForm.fontCustom = configData.font_custom || '';
  configForm.canvas = configData.canvas || '噪音';
  configForm.canvasCustom = configData.canvas_custom || '';
  configForm.audioContext = configData.audio_context || '噪音';
  configForm.audioContextCustom = configData.audio_context_custom || '';
  configForm.mediaDevices = configData.media_devices || '噪音';
  configForm.mediaDevicesCustom = configData.media_devices_custom || '';
  configForm.clientRects = configData.client_rects || '真实';
  configForm.clientRectsCustom = configData.client_rects_custom || '';
  configForm.speechVoices = configData.speech_voices || '隐私';
  configForm.speechVoicesCustom = configData.speech_voices_custom || '';
  configForm.cpuCores = configData.cpu_cores || '自定义';
  configForm.cpuCoresCustom = configData.cpu_cores_custom || '2';
  configForm.memory = configData.memory || '自定义';
  configForm.memoryCustom = configData.memory_custom || '2';
  configForm.doNotTrack = toBoolean(configData.do_not_track, false);
  configForm.doNotTrackCustom = configData.do_not_track_custom || '';
  configForm.screen = configData.screen || '真实';
  configForm.screenCustom = configData.screen_custom || '';
  configForm.Bluetooth = configData.bluetooth || '真实';
  configForm.BluetoothCustom = configData.bluetooth_custom || '';
  configForm.battery = configData.battery || '隐私';
  configForm.batteryCustom = configData.battery_custom || '';
  configForm.portScanProtection = toBoolean(configData.port_scan_protection, true);
  configForm.portScanProtectionCustom = configData.port_scan_protection_custom || '';

  return true;
};

const fetchConfig = async () => {
  if (props.isEdit && props.card) {
    console.log('编辑模式，加载会话详情:', props.card);
    
    try {
      configForm.sessionId = props.card.sessionId || props.card.session_id || '';
      configForm.cardId = props.card.card_id || props.card.cardId || '';
      configForm.name = String(props.card.card_name ?? props.card.cardName ?? '').trim();
      configForm.platformUrl = String(props.card?.platform_url || '').trim();
      if (configForm.platformUrl === 'about:blank') configForm.platformUrl = '';

      const localConfigRes = await ipc.invoke(ipcApiRoute.getConfigInfo, {
        cardId: configForm.cardId,
      });
      const usedLocalConfig = applyCardConfigToForm(localConfigRes?.data || {});

      if (!usedLocalConfig && props.card.sessionId) {
        const sessionRes = await get(`/app/session/${props.card.sessionId}`);
        if (sessionRes.code === 200 && sessionRes.data) {
          const sessionData = sessionRes.data;
          let moreOptions = {};
          if (sessionData.moreOptions) {
            try {
              moreOptions = typeof sessionData.moreOptions === 'string'
                ? JSON.parse(sessionData.moreOptions)
                : sessionData.moreOptions;
            } catch (e) {
              console.error('解析 moreOptions 失败:', e);
            }
          }

          if (!configForm.sessionId) {
            configForm.sessionId = sessionData.sessionId || props.card.sessionId || '';
          }
          if (!configForm.cardId) {
            configForm.cardId = sessionData.cardId || props.card.card_id || '';
          }
          if (!configForm.name) {
            configForm.name = sessionData.sessionName || '';
          }
          if (!configForm.platformUrl) {
            configForm.platformUrl = String(moreOptions.platformUrl || '').trim();
            if (configForm.platformUrl === 'about:blank') configForm.platformUrl = '';
          }

          if (Object.keys(moreOptions).length > 0) {
            configForm.proxyStatus = moreOptions.proxyStatus || configForm.proxyStatus || 'false';
            configForm.proxy = moreOptions.proxy || configForm.proxy || 'noProxy';
            configForm.host = moreOptions.host || configForm.host || '';
            configForm.port = moreOptions.port || configForm.port || '';
            configForm.username = moreOptions.username || configForm.username || '';
            configForm.password = moreOptions.password || configForm.password || '';

            configForm.fingerprintSwitch = moreOptions.fingerprintSwitch !== undefined ? moreOptions.fingerprintSwitch : configForm.fingerprintSwitch;
            configForm.browser = moreOptions.browser || configForm.browser || t('session.config.browserChrome');
            configForm.os = moreOptions.os || configForm.os || 'Windows';
            configForm.userAgent = moreOptions.userAgent || configForm.userAgent || '';
            configForm.webglMetadata = moreOptions.webglMetadata || configForm.webglMetadata || '自定义';
            configForm.webglVendor = moreOptions.webglVendor || configForm.webglVendor || '';
            configForm.webglRenderer = moreOptions.webglRenderer || configForm.webglRenderer || '';
            configForm.webgpu = moreOptions.webgpu || configForm.webgpu || '基于WebGL';
            configForm.webgpuCustom = moreOptions.webgpuCustom || configForm.webgpuCustom || '';
            configForm.webglImage = moreOptions.webglImage || configForm.webglImage || '噪音';
            configForm.webglImageCustom = moreOptions.webglImageCustom || configForm.webglImageCustom || '';
            configForm.webrtc = moreOptions.webrtc || configForm.webrtc || '替换';
            configForm.webrtcCustom = moreOptions.webrtcCustom || configForm.webrtcCustom || '';
            configForm.timezone = moreOptions.timezone || configForm.timezone || '基于IP';
            configForm.timezoneCustom = moreOptions.timezoneCustom || configForm.timezoneCustom || '';
            configForm.geolocation = moreOptions.geolocation || configForm.geolocation || '询问';
            configForm.geolocationCustom = moreOptions.geolocationCustom !== undefined ? moreOptions.geolocationCustom : configForm.geolocationCustom;
            configForm.geolocationLatitude = moreOptions.geolocationLatitude || configForm.geolocationLatitude || '';
            configForm.geolocationLongitude = moreOptions.geolocationLongitude || configForm.geolocationLongitude || '';
            configForm.geolocationAccuracy = moreOptions.geolocationAccuracy || configForm.geolocationAccuracy || '1000';
            configForm.language = moreOptions.language || configForm.language || '自定义';
            configForm.languageCustom = normalizeLanguageCustomForSave(moreOptions.languageCustom || configForm.languageCustom);
            configForm.languages = moreOptions.languages || parseLanguageCustomCodes(configForm.languageCustom);
            configForm.resolution = moreOptions.resolution || configForm.resolution || '自定义';
            configForm.resolutionWidth = moreOptions.resolutionWidth || configForm.resolutionWidth || '';
            configForm.resolutionHeight = moreOptions.resolutionHeight || configForm.resolutionHeight || '';
            configForm.font = moreOptions.font || configForm.font || '自定义';
            configForm.fontCustom = moreOptions.fontCustom || configForm.fontCustom || '';
            configForm.canvas = moreOptions.canvas || configForm.canvas || '噪音';
            configForm.canvasCustom = moreOptions.canvasCustom || configForm.canvasCustom || '';
            configForm.audioContext = moreOptions.audioContext || configForm.audioContext || '噪音';
            configForm.audioContextCustom = moreOptions.audioContextCustom || configForm.audioContextCustom || '';
            configForm.mediaDevices = moreOptions.mediaDevices || configForm.mediaDevices || '噪音';
            configForm.mediaDevicesCustom = moreOptions.mediaDevicesCustom || configForm.mediaDevicesCustom || '';
            configForm.clientRects = moreOptions.clientRects || configForm.clientRects || '真实';
            configForm.clientRectsCustom = moreOptions.clientRectsCustom || configForm.clientRectsCustom || '';
            configForm.speechVoices = moreOptions.speechVoices || configForm.speechVoices || '隐私';
            configForm.speechVoicesCustom = moreOptions.speechVoicesCustom || configForm.speechVoicesCustom || '';
            configForm.cpuCores = moreOptions.cpuCores || configForm.cpuCores || '自定义';
            configForm.cpuCoresCustom = moreOptions.cpuCoresCustom || configForm.cpuCoresCustom || '2';
            configForm.memory = moreOptions.memory || configForm.memory || '自定义';
            configForm.memoryCustom = moreOptions.memoryCustom || configForm.memoryCustom || '2';
            configForm.doNotTrack = moreOptions.doNotTrack !== undefined ? moreOptions.doNotTrack : configForm.doNotTrack;
            configForm.doNotTrackCustom = moreOptions.doNotTrackCustom || configForm.doNotTrackCustom || '';
            configForm.screen = moreOptions.screen || configForm.screen || '真实';
            configForm.screenCustom = moreOptions.screenCustom || configForm.screenCustom || '';
            configForm.Bluetooth = moreOptions.Bluetooth || configForm.Bluetooth || '真实';
            configForm.BluetoothCustom = moreOptions.BluetoothCustom || configForm.BluetoothCustom || '';
            configForm.battery = moreOptions.battery || configForm.battery || '隐私';
            configForm.batteryCustom = moreOptions.batteryCustom || configForm.batteryCustom || '';
            configForm.portScanProtection = moreOptions.portScanProtection !== undefined ? moreOptions.portScanProtection : configForm.portScanProtection;
            configForm.portScanProtectionCustom = moreOptions.portScanProtectionCustom || configForm.portScanProtectionCustom || '';
            configForm.cookie = moreOptions.cookie || configForm.cookie || '';
          }
        } else {
          Notification.message({ message: t('session.messages.fetchDetailFailed'), type: 'error' });
        }
      }

      if (configForm.resolutionWidth && configForm.resolutionHeight) {
        currentResolution.value = `${configForm.resolutionWidth}*${configForm.resolutionHeight}`;
      }
      syncBrowserQuickLinkSelection();
      syncBrowserSessionNameManualFlag();
      console.log('会话详情加载成功:', configForm);
    } catch (error) {
      console.error('获取会话详情出错:', error);
      Notification.message({ message: t('session.messages.fetchDetailError'), type: 'error' });
    }
  } else {
    // Reset form for new session
    Object.keys(configForm).forEach(key => {
      if (key === 'proxyStatus') configForm[key] = 'false';
      else if (key === 'proxy') configForm[key] = 'noProxy';
      else if (key === 'fingerprintSwitch') configForm[key] = true;
      else if (key === 'geolocationCustom') configForm[key] = true;
      else if (key === 'doNotTrack') configForm[key] = false;
      else if (key === 'portScanProtection') configForm[key] = true;
      else configForm[key] = '';
    });
    
    // 生成随机四位数的名称
    const randomNum = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
    configForm.name = `chat_${randomNum}`;
    
    configForm.cardId = nanoid();
    // Use detected OS as default
    configForm.fingerprintSwitch = true;
    configForm.os = currentOS.value;
    configForm.webglMetadata ='自定义';
    configForm.webgpu = '基于WebGL';
    configForm.webglImage ='噪音';
    configForm.webrtc = '替换';
    configForm.timezone= '基于IP';
    configForm.geolocation= '询问',
    configForm.geolocationCustom= true;
    configForm.language = '自定义';
    configForm.languages=['英语'];
    configForm.resolution = '自定义';
    currentResolution.value ='1920*1080';
    configForm.font = '自定义';
    configForm.canvas = '噪音';
    configForm.audioContext ='噪音';
    configForm.mediaDevices ='噪音';
    configForm.clientRects = '真实'; 
    configForm.speechVoices = '隐私';
    configForm.cpuCores = '自定义';
    configForm.cpuCoresCustom = '2';
    configForm.memory = '自定义';
    configForm.memoryCustom ='2';
    configForm.doNotTrack = false;
    configForm.screen = '真实';
    configForm.Bluetooth ='真实';
    configForm.battery = '隐私';
    configForm.portScanProtection = true;
    configForm.platformUrl = '';
    selectedBrowserQuickHost.value = '';
    browserSessionNameManual.value = false;
    if (isBrowserPlatform.value) activeTab.value = 'website';
    // 新建会话：默认填入随机桌面 UA（需在 os 等默认值设好之后）
    await generateRandomUA();
  }
};

onMounted(async () => {
  detectOS();
  if (isBrowserPlatform.value) activeTab.value = 'website';
  await fetchConfig();
  initTimezoneList();
  webglRenderer();
  console.log('timezoneList', timezoneList.value);
  if (ipc?.on) {
    ipc.on(CHECK_NET_PROGRESS_CHANNEL, onCheckNetProgress);
    ipc.on(CHECK_NET_SIMPLE_PROGRESS_CHANNEL, onCheckNetSimpleProgress);
  }
});

onUnmounted(() => {
  invalidateProbeSession();
  if (ipc?.removeListener) {
    ipc.removeListener(CHECK_NET_PROGRESS_CHANNEL, onCheckNetProgress);
    ipc.removeListener(CHECK_NET_SIMPLE_PROGRESS_CHANNEL, onCheckNetSimpleProgress);
  }
  // 设置关闭：平台页必须恢复可展示；若已切到 Home/设置等，保持 false（由 Index.vue 负责）
  if (isOnPlatformPage()) {
    setSessionViewDisplayAllowed(true);
  }
});

const generateFingerprint = async () => {
    await generateRandomUA();
    Notification.message({ message: t('session.messages.newFingerprint'), type: 'success' });
};

const detectFingerprint = async () => {
  if (!configForm.sessionId && !props.card?.sessionId) {
    Notification.message({ message: '请先保存或选择一个会话后再执行检测', type: 'warning' });
    return;
  }
  
  try {
    const cardId = configForm.cardId || props.card?.cardId;
    if (!cardId) {
      Notification.message({ message: '会话 ID 缺失，请先选择或保存会话', type: 'warning' });
      return;
    }

    const res = await ipc.invoke(ipcApiRoute.detectFingerprint, { cardId });
    if (res && res.status) {
      Notification.message({ message: res.message, type: 'success' });
    } else {
      Notification.message({ message: res.message || '打开检测窗口失败', type: 'error' });
    }
  } catch (error) {
    console.error('检测指纹失败:', error);
    Notification.message({ message: `调用接口失败: ${error.message || '未知错误'}`, type: 'error' });
  }
};

const detectChineseFingerprint = async () => {
  if (!configForm.sessionId && !props.card?.sessionId) {
    Notification.message({ message: '请先保存或选择一个会话后再执行检测', type: 'warning' });
    return;
  }
  
  try {
    const cardId = configForm.cardId || props.card?.cardId;
    if (!cardId) {
      Notification.message({ message: '会话 ID 缺失，请先选择或保存会话', type: 'warning' });
      return;
    }

    const res = await ipc.invoke(ipcApiRoute.detectFingerprint, { 
      cardId, 
      url: 'https://zw.ul25.com/' 
    });
    if (res && res.status) {
      Notification.message({ message: res.message, type: 'success' });
    } else {
      Notification.message({ message: res.message || '打开检测窗口失败', type: 'error' });
    }
  } catch (error) {
    console.error('检测指纹失败:', error);
    Notification.message({ message: `调用接口失败: ${error.message || '未知错误'}`, type: 'error' });
  }
};

watch(() => props.card, () => {
  invalidateProbeSession();
  networkCheckResultText.value = '';
  currentNetworkLoading.value = false;
  resetProxyNetCheckUi();
  resetProxyNetSimpleUi();
  fetchConfig();
});

watch(() => configForm.webglMetadata, (val) => {
  if (val === '真实') {
    const info = getWebGLInfo();
    configForm.webglVendor = info.vendor;
    configForm.webglRenderer = info.renderer;
  } else if (val === '关闭硬件加速') {
    configForm.webglVendor = 'Google Inc. (Google)';
    configForm.webglRenderer = 'Google SwiftShader';
  } else if (val === '自定义') {
    if (!configForm.webglVendor || !configForm.webglRenderer) {
      const info = getWebGLInfo();
      configForm.webglVendor = info.vendor;
      configForm.webglRenderer = info.renderer;
    }
  }
});



watch(() => configForm.webgpu, async (val) => {
  if (val === '基于WebGL') {
    configForm.webgpuCustom = t('session.config.webgpuDescWebGL');
  } else if (val === '真实') {
    configForm.webgpuCustom = await getWebGPUInfo();
  } else if (val === '禁用') {
    configForm.webgpuCustom = t('session.config.webgpuDescDisabled');
  }
}, { immediate: true });

watch(() => configForm.webglImage, (val) => {
  if (val === '噪音') {
    configForm.webglImageCustom = t('session.config.webglImageDescNoise');
  } else if (val === '真实') {
    const info = getWebGLInfo();
    configForm.webglImageCustom = `${info.vendor} ${info.renderer}`;
  }
}, { immediate: true });

watch(() => configForm.webrtc, async (val) => {
  if (val === '替换') {
    configForm.webrtcCustom = t('session.config.webrtcDescReplace');
  } else if (val === '真实') {
    configForm.webrtcCustom = await getWebRTCIP();
  } else if (val === '禁用') {
    configForm.webrtcCustom = t('session.config.webrtcDescDisabled' , {ip:''});
  }
}, { immediate: true });

watch(() => [configForm.geolocation, configForm.geolocationCustom], async ([geo, custom]) => {
  if (geo === '询问' && custom) {
    const data = await getIPGeolocation();
    if (data) {
      configForm.geolocationLatitude = data.latitude;
      configForm.geolocationLongitude = data.longitude;
      configForm.geolocationAccuracy = data.accuracy;
    }
  } else  {
    configForm.geolocationLatitude = '';
    configForm.geolocationLongitude = '';
    configForm.geolocationAccuracy = '';
  }
}, { immediate: false });

watch(() => configForm.language, async (val) => {
  if (val === '基于IP') {
    configForm.languageCustom = t('session.config.languageDetecting');
    const result = await getIPLanguage();
    console.log('1000', result);
    
    configForm.languageCustom = result.display;
    if (result.list.length > 0) {
      configForm.languages = result.list;
    }
  } else {
    configForm.languageCustom = '';
    configForm.languages = ['en-US']
  }
}, { immediate: true });

watch(() => configForm.timezone, async (val) => {
  if (val === '基于IP') {
    configForm.timezoneCustom = t('session.status.detectingTimezone');
    configForm.timezoneCustom = await getIPTimezone();
  } else if (val === '真实') {
    const tzName = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const hourOffset = moment.tz(tzName).utcOffset() / 60;
    const sign = hourOffset >= 0 ? '+' : '';
    configForm.timezoneCustom = tzName;
  }
}, { immediate: true });



watch(() => configForm.resolution, (val) => {
  if (val === '真实') {
    const { width, height } = window.screen;
    configForm.resolutionWidth = width;
    configForm.resolutionHeight = height;
  }
}, { immediate: true });


const handleRefreshFonts = (silent = false) => {
  const fontPool = [
    'Arial', 'Helvetica', 'Times New Roman', 'Courier New', 'Verdana', 'Georgia', 
    'Palatino', 'Garamond', 'Bookman', 'Comic Sans MS', 'Trebuchet MS', 'Arial Black', 
    'Impact', 'Tahoma', 'Geneva', 'Segoe UI', 'Roboto', 'Open Sans', 'Lato', 'Montserrat',
    'Noto Sans', 'Gill Sans', 'Helvetica Neue', 'STIXGeneral', 'Gabriola', 'Andale Mono'
  ];
  const count = Math.floor(Math.random() * 11) + 10;
  const selected = [];
  for(let i=0; i<count; i++) {
    const randomFont = fontPool[Math.floor(Math.random() * fontPool.length)];
    if(!selected.includes(randomFont)) selected.push(randomFont);
  }
  configForm.fontCustom = selected.join(', ');
  if (!silent) {
    Notification.message({ message: t('session.messages.newFontFingerprint'), type: 'success' });
  }
};

watch(() => configForm.font, async (val, oldVal) => {
  if (val === '真实') {
    if ('queryLocalFonts' in window) {
      try {
        const fonts = await window.queryLocalFonts();
        const fontNames = fonts.map(f => f.fullName);
        configForm.fontCustom = [...new Set(fontNames)].join(', ');
      } catch (err) {
        console.warn('获取真实字体失败:', err);
      }
    }
  } else if (val === '自定义') {
    if (oldVal === '真实' || !configForm.fontCustom) {
      handleRefreshFonts(true);
    }
  }
}, { immediate: true });

 const webglRenderer =() => {
   const info = getWebGLInfo();
   configForm.webglVendor = info.vendor;
   configForm.webglRenderer = info.renderer;
 }
const handleRefreshWebGlInfo = () => {
   const info = getWebGLInfo();
   configForm.webglVendor = info.vendor;
   configForm.webglRenderer = info.renderer;
   Notification.message({ message: t('session.messages.refreshWebGL'), type: 'success' });
}

watch(() => configForm.canvas, (val) => {
  if (val === '噪音') {
    configForm.canvasCustom = t('session.config.canvasDescNoise');
  } else if (val === '真实') {
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const txt = 'BrowserLeaks,com <canvas> 1.0';
      ctx.textBaseline = 'top';
      ctx.font = '14px "Arial"';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#f60';
      ctx.fillRect(125, 1, 62, 20);
      ctx.fillStyle = '#069';
      ctx.fillText(txt, 2, 15);
      ctx.fillStyle = 'rgba(102, 204, 0, 0.7)';
      ctx.fillText(txt, 4, 17);
      const dataURL = canvas.toDataURL();
      // 截取一部分作为展示，避免过长
      // configForm.canvasCustom = '即将使用当前电脑真实的 Canvas指纹信息 (Hash: ' + dataURL.substring(dataURL.length - 20) + ')'; 
       configForm.canvasCustom = dataURL; 
    } catch (e) {
       configForm.canvasCustom = `${t('session.options.real')} Canvas ${t('session.status.failed')}`;
    }
  }
}, { immediate: true });

watch(() => configForm.audioContext, async (val) => {
  if (val === '噪音') {
    configForm.audioContextCustom = t('session.config.audioContextDescNoise');
  } else if (val === '真实') {
    configForm.audioContextCustom = await getAudioContextFingerprint();
  }
}, { immediate: true });

watch(() => configForm.mediaDevices, async (val) => {
  if (val === '噪音') {
    configForm.mediaDevicesCustom = t('session.config.mediaDevicesDescNoise');
  } else if (val === '真实') {
     try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter(d => d.kind === 'videoinput').length;
      const audioInputs = devices.filter(d => d.kind === 'audioinput').length;
      const audioOutputs = devices.filter(d => d.kind === 'audiooutput').length;
      configForm.mediaDevicesCustom = t('session.config.mediaDevicesDescReal', { v: videoInputs, ai: audioInputs, ao: audioOutputs });
    } catch (e) {
      configForm.mediaDevicesCustom = t('session.config.mediaDevicesDescFailed');
    }
  }
}, { immediate: true });

watch(() => configForm.clientRects, (val) => {
  if (val === '噪音') {
    configForm.clientRectsCustom = t('session.config.clientRectsDescNoise');
  } else if (val === '真实') {
    try {
      const element = document.createElement('div');
      element.innerHTML = 'BrowserLeaks,com <br> ClientRects Fingerprinting';
      element.style.position = 'absolute';
      element.style.left = '-9999px';
      element.style.fontSize = '14px';
      element.style.fontFamily = 'Arial';
      document.body.appendChild(element);
      const rects = element.getClientRects();
      let serialized = '';
      for (const rect of rects) {
        serialized += `${rect.x},${rect.y},${rect.width},${rect.height},${rect.top},${rect.right},${rect.bottom},${rect.left},`;
      }
      document.body.removeChild(element);
      
      // Calculate a simple hash from the serialized string
      let hash = 0;
      for (let i = 0; i < serialized.length; i++) {
        const char = serialized.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash |= 0; // Convert to 32bit integer
      }
        console.log('clientRects指纹检测 (Main Process):', Math.abs(hash).toString(16));
      configForm.clientRectsCustom = t('session.config.clientRectsDescReal', { hash: Math.abs(hash).toString(16) });
    } catch (e) {
      configForm.clientRectsCustom = t('session.config.clientRectsDescFailed');
    }
  }
}, { immediate: true });

watch(() => configForm.speechVoices, (val) => {
  if (val === '隐私') {
    configForm.speechVoicesCustom = t('session.config.speechVoicesDescPrivacy');
  } else if (val === '真实') {
    const voices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
    configForm.speechVoicesCustom = t('session.config.speechVoicesDescReal', { n: voices.length });
    if (voices.length === 0 && window.speechSynthesis) {
         window.speechSynthesis.onvoiceschanged = () => {
             const updatedVoices = window.speechSynthesis.getVoices();
             if (configForm.speechVoices === '真实') {
                 configForm.speechVoicesCustom = t('session.config.speechVoicesDescReal', { n: updatedVoices.length });
             }
         };
    }
  }
}, { immediate: true });

watch(() => configForm.cpuCores, (val) => {
  if (val === '真实') {
    const cores = navigator.hardwareConcurrency || 'Unknown';
    configForm.cpuCoresCustom = t('session.config.cpuCoresReal', { cores: cores });
  } else if (val === '自定义') {
    if (configForm.cpuCoresCustom && configForm.cpuCoresCustom.includes('使用当前电脑真实的')) {
      configForm.cpuCoresCustom = '2';
    }
  }
}, { immediate: true });

watch(() => configForm.memory, (val) => {
  if (val === '真实') {
    const memory = navigator.deviceMemory || 'Unknown';
    configForm.memoryCustom = t('session.config.memoryReal', { memory: memory });
  } else if (val === '自定义') {
    if (configForm.memoryCustom && configForm.memoryCustom.includes('使用当前电脑真实')) {
      configForm.memoryCustom = '2';
    }
  }
}, { immediate: true });

watch(() => configForm.doNotTrack, (val) => {
  if (val === true) {
    configForm.doNotTrackCustom = '1';
  } else if (val === false) {
    configForm.doNotTrackCustom = '0';
  }
}, { immediate: true });

watch(() => configForm.screen, (val) => {
  if (val === '噪音') {
    configForm.screenCustom = t('session.config.screenDescNoise');
  } else if (val === '真实') {
    const { width, height, colorDepth, pixelDepth } = window.screen;
    configForm.screenCustom = `${width},${height}`;
  }
}, { immediate: true });

const getBluetoothFingerprint = async () => {
  try {
    // 调用主进程接口获取真实蓝牙信息
    const res = await ipc.invoke(ipcApiRoute.getBluetoothInfo, {});
    
    if (res && res.status && res.data) {
      const { available, devices, features, hash } = res.data;
      if (!available) {
        return t('session.status.bluetoothUnavailable');
      }

      // 如果有设备，取第一个设备名称作为代表，或者显示设备总数
      const deviceDesc = devices.length > 0 ? devices[0] : t('session.options.on');
      console.log('蓝牙指纹检测 (Main Process):', res.data);
        //  available = deviceDesc
      const  paired = devices.length
        // features =features 
        //  hash =hash  
          const bluetoothInfo =`${available}-${paired}-${features}-${hash}` 
      // 构建详细的指纹信息文本
      return   bluetoothInfo
    } else {
      return t('session.status.bluetoothNotSupported');
    }
  } catch (e) {
    console.error('蓝牙指纹检测失败:', e);
    return `${t('session.status.failed')}: ${e.message || t('session.status.unknown')}`;
  }
};

const getBatteryFingerprint = async () => {
  if (!navigator.getBattery) {
    return t('session.status.batteryNotSupported');
  }

  try {
    const battery = await navigator.getBattery();
    
    // 构建电池指纹信息
    const fingerprintData = {
      charging: battery.charging,
      chargingTime: battery.chargingTime,
      dischargingTime: battery.dischargingTime,
      level: battery.level
    };

    // 判断设备类型
    let deviceType = t('session.config.deviceUnknown');
    if (fingerprintData.chargingTime === Infinity && fingerprintData.dischargingTime === Infinity) {
      deviceType = t('session.config.deviceDesktop');
    } else {
      deviceType = t('session.config.deviceMobile');
    }

    // 生成指纹哈希
    const fingerprintString = JSON.stringify({
      charging: fingerprintData.charging,
      hasChargingTime: fingerprintData.chargingTime !== Infinity,
      hasDischargingTime: fingerprintData.dischargingTime !== Infinity,
      levelRange: Math.floor(fingerprintData.level * 10) / 10 // 精确到0.1
    });
    
    let hash = 0;
    for (let i = 0; i < fingerprintString.length; i++) {
      const char = fingerprintString.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    const fingerprintHash = Math.abs(hash).toString(16).substring(0, 8);

    // 构建详细的指纹信息文本
    const levelPercent = Math.round(fingerprintData.level * 100);
    const chargingStatus = fingerprintData.charging ? t('session.options.on') : t('session.options.off');
    return t('session.config.batteryDescRealMsg', { type: deviceType, level: levelPercent, status: chargingStatus, hash: fingerprintHash });

  } catch (e) {
    console.error('电池指纹检测失败:', e);
    return `${t('session.status.failed')}: ${e.message || t('session.status.unknown')}`;
  }
};

const getAudioContextFingerprint = async () => {
  try {
    const audioContext = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 44100, 44100);
    
    const sampleRate = audioContext.sampleRate;
    const maxChannels = audioContext.destination.maxChannelCount || 2;

    const oscillator = audioContext.createOscillator();
    oscillator.type = 'triangle';
    oscillator.frequency.value = 10000;

    const compressor = audioContext.createDynamicsCompressor();
    compressor.threshold.value = -50;
    compressor.knee.value = 40;
    compressor.ratio.value = 12;
    compressor.attack.value = 0;
    compressor.release.value = 0.25;

    oscillator.connect(compressor);
    compressor.connect(audioContext.destination);
    oscillator.start(0);

    const buffer = await audioContext.startRendering();
    const data = buffer.getChannelData(0);
    
    // 生成稳健的哈希值
    let hash = 0;
    for (let i = 0; i < data.length; i++) {
        if (i % 100 === 0) { // 抽样以提高效率
            hash = ((hash << 5) - hash) + Math.round(data[i] * 1000000);
            hash |= 0;
        }
    }
    const fingerprintHash = Math.abs(hash).toString(16);

    return t('session.config.audioContextDescRealMsg', { s: sampleRate, c: maxChannels, h: fingerprintHash });
  } catch (e) {
    console.error('AudioContext指纹检测失败:', e);
    return `${t('session.options.real')} AudioContext ${t('session.status.failed')}`;
  }
};

watch(() => configForm.Bluetooth, async (val) => {
  if (val === '隐私') {
    configForm.BluetoothCustom = t('session.config.bluetoothDescPrivacy');
  } else if (val === '真实') {
    // configForm.BluetoothCustom = t('session.status.detectingBluetooth');
    configForm.BluetoothCustom = await getBluetoothFingerprint();
  }
}, { immediate: true });

watch(() => configForm.battery, async (val) => {
  if (val === '隐私') {
    configForm.batteryCustom = t('session.config.batteryDescPrivacy');
  } else if (val === '真实') {
    // configForm.batteryCustom = t('session.status.detectingBattery');
    configForm.batteryCustom = await getBatteryFingerprint();
  }
}, { immediate: true });

watch(() => configForm.portScanProtection, (val) => {
  if (val === true) {
    // configForm.portScanProtectionCustom = t('session.config.portScanDescOn');
  } else {
    configForm.portScanProtectionCustom = '';
  }
}, { immediate: true });


const handleEditFonts = () => {
  fontDialogVisible.value = true;
  selectedFontsInDialog.value = configForm.fontCustom ? configForm.fontCustom.split(',').map(f => f.trim()) : [];
};

const confirmEditFont = () => {
  configForm.fontCustom = selectedFontsInDialog.value.join(', ');
  fontDialogVisible.value = false;
};
const handleRefreshResolution = () => {
  const randomRes = resolutionOptions.value[Math.floor(Math.random() * resolutionOptions.value.length)];
  currentResolution.value = randomRes;
  Notification.message({ message: t('session.messages.newResolution'), type: 'success' });
};
const addLanguage = async () => {
  addLanguageVisible.value = true;
  if (allLanguages.value.length === 0) {
    try {
      const res = await get('/app/languageList/languageList');
      if (res.code === 200) {
        console.log('lb', res.data);
        
        allLanguages.value = res.data || [];
        
      }
    } catch (error) {
      console.error('获取语言列表失败:', error);
    }
  }
  selectedLanguagesInDialog.value = configForm.languages.map(resolveLanguageCode).filter(Boolean);
};

const confirmAddLanguage = () => {
  configForm.languages = [...selectedLanguagesInDialog.value];
  configForm.languageCustom = normalizeLanguageCustomForSave('', configForm.languages);
  addLanguageVisible.value = false;
};

const handleLanguageCommand = (command, index) => {
  const list = configForm.languages;
  if (command === 'top') {
    const item = list.splice(index, 1)[0];
    list.unshift(item);
  } else if (command === 'up') {
    if (index > 0) {
      [list[index], list[index - 1]] = [list[index - 1], list[index]];
    }
  } else if (command === 'down') {
    if (index < list.length - 1) {
      [list[index], list[index + 1]] = [list[index + 1], list[index]];
    }
  } else if (command === 'delete') {
    list.splice(index, 1);
  }
  configForm.languageCustom = normalizeLanguageCustomForSave('', list);
};
async function confirmClick() {
  if (confirmSubmitting.value) {
    return;
  }
  if (!configForm.name) {
    Notification.message({ message: t('session.messages.nicknameRequired'), type: 'warning' });
    return;
  }
  if (isBrowserPlatform.value) {
    const normalizedUrl = normalizeBrowserUrl(configForm.platformUrl);
    if (!normalizedUrl) {
      Notification.message({ message: '请设置默认网址', type: 'warning' });
      activeTab.value = 'website';
      return;
    }
    configForm.platformUrl = normalizedUrl;
  }
  const moreOptions = JSON.stringify(configForm);
  const data = {
    sessionId: configForm.sessionId,
    sessionName: configForm.name,
    avatarUrl: '',
    groupName: '',
    moreOptions: moreOptions,
    status: 0,
    platform: props.platform,
    cardId: configForm.cardId,
    activeStatus: 0,
    onlineStatus:1,
    accountId:accountId
  };
  console.log('data会话参数',data);
  
  try {
    confirmSubmitting.value = true;
    // 新建：走服务端创建；编辑：跳过服务端（避免 sessionId 缺失报「没有数据」），只写本地
    let res = { code: 200 };
    if (!props.isEdit) {
      res = await post('/app/session', data);
    }

    if (res.code === 200) {
      // 准备 IPC 配置数据
      const argsConfig = {
        card_id: data.cardId,
        name: configForm.name,
        
        user_agent: configForm.userAgent,
        cookie: configForm.cookie,
        proxy_status: configForm.proxyStatus || 'false',
        proxy_type: configForm.proxy || '',
        proxy_host: configForm.host || '',
        proxy_port: configForm.port || '',
        proxy_username: configForm.username || '',
        proxy_password: configForm.password || '',
        fingerprint_switch: String(configForm.fingerprintSwitch),
        browser: configForm.browser,
        os: configForm.os,
        webgl_metadata: configForm.webglMetadata,
        webgl_vendor: configForm.webglVendor,
        webgl_renderer: configForm.webglRenderer,
        webgpu: configForm.webgpu,
        webgl_image: configForm.webglImage,
        webrtc: configForm.webrtc,
        webrtc_custom: configForm.webrtcCustom,
        timezone: configForm.timezone,
        geolocation: configForm.geolocation,
        geolocation_custom: String(configForm.geolocationCustom),
        language: Array.isArray(configForm.language) ? JSON.stringify(configForm.language) : String(configForm.language || ''),
        language_custom: normalizeLanguageCustomForSave(configForm.languageCustom, configForm.languages), 
        resolution: configForm.resolution,
        resolution_width: configForm.resolutionWidth,
        resolution_height: configForm.resolutionHeight,
        font: configForm.font,
        font_custom: configForm.fontCustom,
        canvas: configForm.canvas,
        audio_context: configForm.audioContext,
        media_devices: configForm.mediaDevices,
        client_rects: configForm.clientRects,
        speech_voices: configForm.speechVoices,
        cpu_cores: configForm.cpuCores,
        cpu_cores_custom: configForm.cpuCoresCustom,
        memory: configForm.memory,
        memory_custom: configForm.memoryCustom,
        do_not_track: String(configForm.doNotTrack),
        do_not_track_custom: configForm.doNotTrackCustom,
        screen: configForm.screen,
        screen_custom: configForm.screenCustom,
        bluetooth: configForm.Bluetooth,
        battery: configForm.battery,
        battery_custom: configForm.batteryCustom,
        port_scan_protection: String(configForm.portScanProtection),
        port_scan_protection_custom: configForm.portScanProtectionCustom,
        geolocation_latitude: String(configForm.geolocationLatitude || ''),
        geolocation_longitude: String(configForm.geolocationLongitude || ''),
        geolocation_accuracy: String(configForm.geolocationAccuracy || '1000'),
        canvas_custom: configForm.canvasCustom,
        audio_context_custom: configForm.audioContextCustom,
        media_devices_custom: configForm.mediaDevicesCustom,
        client_rects_custom: configForm.clientRectsCustom,
        speech_voices_custom: configForm.speechVoicesCustom,
        webgl_image_custom: configForm.webglImageCustom,
        webgpu_custom: configForm.webgpuCustom,
        timezone_custom: configForm.timezoneCustom,
        bluetooth_custom: configForm.BluetoothCustom,
        webrtc_custom: configForm.webrtcCustom
      };

      // 如果是新建会话，先通过 IPC 添加
      if (!props.isEdit) {
        console.log('data', res.data);
        
        const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
        const accountId = userInfo.accountId;
        const addArgs = {
          activeStatus: false,
          cardId: configForm.cardId,
          title: configForm.name,
          name: configForm.name,
          online: false,
          platform: props.platform,
          accountId: accountId,
          sessionId: res.data && (typeof res.data === 'object' ? (res.data.id || res.data.sessionId) : res.data)
        };
        if (isBrowserPlatform.value) {
          addArgs.platformUrl = configForm.platformUrl;
        }
        console.log('addIPC', addArgs);
        
        const addRes = await ipc.invoke(ipcApiRoute.addSession, addArgs);
        if (addRes && addRes.status === false) {
           Notification.message({ message: addRes.message || t('session.messages.saveFailed'), type: 'error' });
           return;
        }
      }

      if (isBrowserPlatform.value && configForm.platformUrl && props.isEdit) {
        const urlRes = await ipc.invoke(ipcApiRoute.updateCardPlatformUrl, {
          cardId: configForm.cardId,
          platform: props.platform,
          accountId,
          platformUrl: configForm.platformUrl,
        });
        if (urlRes && urlRes.status === false) {
          Notification.message({ message: urlRes.message || '保存网址失败', type: 'error' });
          return;
        }
      }

      // 无论新建还是编辑，都同步配置信息
      const configRes = await ipc.invoke(ipcApiRoute.addConfigInfo, argsConfig);
      if (configRes && configRes.status === false) {
          Notification.message({ message: configRes.message || t('session.messages.saveFailed'), type: 'error' });
          return;
      }
      Notification.message({ message: props.isEdit ? t('session.messages.updateSuccess') : t('session.messages.addSuccess'), type: 'success' });
      if (props.isEdit) {
        // 保存成功后触发会话刷新（不阻塞等待完成），让新配置尽快生效
        ipc.invoke(ipcApiRoute.refreshSession, {
          cardId: configForm.cardId,
          platform: props.platform,
          accountId,
        }).then((refreshRes) => {
          if (refreshRes && refreshRes.status === false) {
            Notification.message({ message: refreshRes.message || '保存成功，但刷新会话失败', type: 'warning' });
          }
        }).catch((error) => {
          Notification.message({ message: error?.message || '保存成功，但刷新会话失败', type: 'warning' });
        });
        // 等待一小段时间给刷新请求启动，再关闭设置窗口
        await new Promise((resolve) => setTimeout(resolve, 567));
      }
      
      // 关闭前先恢复显示许可，避免父组件立刻 setActiveStatus / selectSession 时仍被门闩挡住
      await setSessionViewDisplayAllowed(true);
      // 触发 confirm 事件，父组件（如 WhatsApp.vue）会监听到并调用 getAllSessions() 刷新列表
      emit('confirm', { cardId: configForm.cardId, isNew: !props.isEdit });
    } else {
      Notification.message({ message: res.msg || t('session.messages.saveFailed'), type: 'error' });
    }
  } catch (error) {
    console.error('保存会话失败:', error);
    Notification.message({ message: t('session.messages.saveCheckNetwork'), type: 'error' });
  } finally {
    confirmSubmitting.value = false;
  }
};

const cancelClick = async () => {
  invalidateProbeSession();
  await setSessionViewDisplayAllowed(true);
  emit('cancel');
};
</script>

<template>
  <div class="settings-container">
    <div class="settings-header">
      <h3 class="header-title">{{ isEdit ? $t('session.config.editTitle') : $t('session.config.newTitle') }}</h3>
    </div>

    <div class="settings-basic-strip">
      <div class="session-name-row">
        <span class="session-name-inline-label">{{ $t('session.config.nickname') }}</span>
        <el-input
          v-model="configForm.name"
          class="session-name-inline-input"
          :placeholder="$t('session.config.nicknamePlaceholder')"
          @input="markBrowserSessionNameManual"
        />
      </div>
    </div>

    <div class="settings-content">
      <!-- Left Column: Configuration Tabs -->
      <div class="config-section">
        <el-tabs v-model="activeTab" class="custom-tabs">
          <el-tab-pane v-if="isBrowserPlatform" :label="$t('session.tabs.website')" name="website">
            <div class="browser-url-page scroll-area">
              <div class="browser-url-hero">
                <div class="browser-url-search">
                  <el-input
                    v-model="configForm.platformUrl"
                    size="large"
                    clearable
                    placeholder="请输入网址"
                    @keyup.enter="configForm.platformUrl = normalizeBrowserUrl(configForm.platformUrl)"
                  >
                    <template #prefix>
                      <i class="iconfont icon-search"></i>
                    </template>
                  </el-input>
                </div>
                <p class="browser-url-tip">设置后将作为该会话的默认首页，可在 Browser 工具栏 Home 按钮打开</p>
              </div>
              <div class="browser-url-shortcuts">
                <section v-for="group in browserQuickLinkGroups" :key="group.title" class="shortcut-group">
                  <h4 class="shortcut-group-title">{{ group.title }}</h4>
                  <div class="shortcut-grid">
                    <button
                      v-for="link in group.links"
                      :key="link.url"
                      type="button"
                      class="shortcut-item"
                      :class="{ 'is-selected': isBrowserQuickLinkSelected(link) }"
                      @click="pickBrowserQuickUrl(link)"
                    >
                      <span class="shortcut-name">
                        {{ link.name }} <template v-if="link.name_cn"> {{ link.name_cn }}</template>
                      </span>
                      <span class="shortcut-host">{{ link.host }}</span>
                      <span class="shortcut-desc">{{ link.desc }}</span>
                    </button>
                  </div>
                </section>
              </div>
            </div>
          </el-tab-pane>

          <el-tab-pane :label="$t('session.tabs.fingerprint')" name="fingerprint">
            <div class="scroll-area">
              <el-form :model="configForm" label-width="120px" label-position="left">
                <el-form-item :label="$t('session.config.fingerprintSwitch')">
                  <el-switch v-model="configForm.fingerprintSwitch" active-color="#13ce66"></el-switch>
                </el-form-item>
                
                <el-form-item :label="$t('session.config.browser')"  style="display:none" >
                  <el-select v-model="configForm.browser" :placeholder="$t('session.config.browserAuto')" style="width: 100%">
                    <template #prefix>
                        <i class="iconfont icon-chrome" style="color: #409EFF; margin-right: 4px;"></i>
                    </template>
                    <el-option :label="$t('session.config.browserChrome')" value="Chrome随机版本"></el-option>
                    <el-option label="130 " value="130"></el-option>
                    <el-option label="129" value="129"></el-option>
                    <el-option label="128" value="128"></el-option>
                    <el-option label="127" value="127"></el-option>
                    <el-option label="126" value="126"></el-option>
                  </el-select>
                </el-form-item>

                <el-form-item :label="$t('session.config.os')" style="display:none">
                  <div class="flex-column">
                  <el-radio-group v-model="configForm.os">
                    <el-radio-button label="Windows" :disabled="currentOS !== 'Windows'">
                        <div class="radio-content"> <i class="iconfont icon-windows" style="color: #666666; margin-right: 4px;"></i><span>Windows</span></div>
                    </el-radio-button>
                    <el-radio-button label="macOS" :disabled="currentOS !== 'macOS'">
                        <div class="radio-content"><i class="iconfont icon-mac" style="color: #666666; margin-right: 4px;"></i><span>macOS</span></div>
                    </el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip">{{ $t('session.config.osDefaultTip') }}</div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.userAgent')">
                  <div class="flex-column ua-form-wrap">
                  <div class="fex-row-textarea">
                    <el-input
                      class="ua-textarea-main"
                      type="textarea"
                      v-model="configForm.userAgent"
                      :rows="4"
                      readonly
                      placeholder="Mozilla/5.0..."
                    />
                    <div class="ua-generate-btns">
                      <el-button :icon="Refresh" @click="generateRandomUA">{{ $t('session.config.autoGenerate') }}</el-button>
                      <el-button v-if="isBrowserPlatform" :icon="Iphone" @click="generateMobileUA">{{ $t('session.config.generateMobileUA') }}</el-button>
                    </div>
                  </div>
                  <div class="form-sub-tip ua-tip">{{ $t('session.config.userAgentDesktopTip') }}</div>
                  </div>
                </el-form-item>
                <el-form-item :label="$t('session.config.webglMetadata')">
                  <div class="flex-column">
                  <el-radio-group v-model="configForm.webglMetadata">
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                    <el-radio-button label="关闭硬件加速">{{ $t('session.config.webglCloseTip') }}</el-radio-button>
                    <el-radio-button label="自定义">{{ $t('session.options.custom') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.webglMetadata==='真实'">{{ $t('session.config.webglRealTip') }}</div>
                   <div class="form-sub-tip" v-if="configForm.webglMetadata==='关闭硬件加速'">{{ $t('session.config.webglCloseTip') }}</div>
                    <div class="form-sub-tip" v-if="configForm.webglMetadata==='自定义'">{{ $t('session.config.webglCustomTip') }}</div>
                  </div>
                </el-form-item>
                <div class="form-box" v-if="configForm.webglMetadata==='自定义'">
                <el-form-item label="" label-width="0px">
                  <div class="flex-row">
                    <div class="item-label">{{ $t('session.config.vendor') }}</div>
                    <el-input v-model="configForm.webglVendor" disabled :placeholder="$t('session.config.vendorPlaceholder')"></el-input>
                    <span class="refresh-icon" ></span>
                  </div>
                </el-form-item>
                
                <el-form-item label="" label-width="0px">
                  <div class="flex-row">
                    <div class="item-label">{{ $t('session.config.renderer') }}</div>
                    <el-input v-model="configForm.webglRenderer" disabled style="width:100%" :placeholder="$t('session.config.rendererPlaceholder')"></el-input>
                    <span class="refresh-icon" @click="handleRefreshWebGlInfo"><i class="iconfont icon-refresh"></i></span>
                  </div>
                </el-form-item>
                </div>
                <el-form-item :label="$t('session.config.webgpu')">
                    <div class="flex-column">
                      {{configForm.webgpuCustom}}
                  <el-radio-group v-model="configForm.webgpu">
                    <el-radio-button label="基于WebGL">{{ $t('session.config.webgpuDescWebGL') }}</el-radio-button>
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                    <el-radio-button label="禁用">{{ $t('session.options.disabled') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.webgpu==='基于WebGL'">{{ $t('session.config.webgpuDescWebGL') }}</div>
                   <div class="form-sub-tip" v-if="configForm.webgpu==='真实'">{{ $t('session.config.webgpuDescReal') }}</div>
                    <div class="form-sub-tip" v-if="configForm.webgpu==='禁用'">{{ $t('session.config.webgpuDescDisabled') }}</div>

                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.webglImage')">
                  <div class="flex-column">
                  <el-radio-group v-model="configForm.webglImage">
                    <el-radio-button label="噪音">{{ $t('session.options.noise') }}</el-radio-button>
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                  </el-radio-group>
                   <div class="form-sub-tip" v-if="configForm.webglImage==='噪音'">
                    {{ $t('session.config.webglImageDescNoise') }}
                   </div>
                    <div class="form-sub-tip" v-if="configForm.webglImage==='真实'">{{ $t('session.config.webglImageDescReal') }}</div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.webrtc')">
                   <div class="flex-column">
                  <el-radio-group v-model="configForm.webrtc">
                    <el-radio-button label="替换">{{ $t('session.options.replace') }}</el-radio-button>
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                    <el-radio-button label="禁用">{{ $t('session.options.disabled') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.webrtc==='替换'">{{ $t('session.config.webrtcDescReplace') }}</div>
                   <div class="form-sub-tip" v-if="configForm.webrtc==='真实'">{{ $t('session.config.webrtcDescReal') }}</div>
                    <div class="form-sub-tip" v-if="configForm.webrtc==='禁用'">{{ $t('session.config.webrtcDescDisabled') }}</div>
                    
                    <!-- 新增 webrtcCustom 输入框 -->
                    <div class="form-sub-input" v-if="configForm.webrtc === '替换'" style="margin-top: 8px;">
                      <div class="flex-row">
                        <el-input v-model="configForm.webrtcCustom" :placeholder="$t('session.config.webrtcCustomPlaceholder') || '请输入伪装的 IP 地址'"></el-input>
                        <span class="refresh-icon" @click="async () => { configForm.webrtcCustom = await getWebRTCIP() }" style="margin-left: 8px; cursor: pointer;">
                          <i class="iconfont icon-refresh"></i>
                        </span>
                      </div>
                    </div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.timezone')">
                  <div class="flex-column">
                    {{ configForm.timezoneCustom }}
                  <el-radio-group v-model="configForm.timezone">
                    <el-radio-button label="基于IP">{{ $t('session.options.basedOnIP') }}</el-radio-button>
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                    <el-radio-button label="自定义">{{ $t('session.options.custom') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.timezone==='基于IP'">{{ $t('session.config.timezoneDescIP') }}</div>
                   <div class="form-sub-tip" v-if="configForm.timezone==='真实'">{{ $t('session.config.timezoneDescReal', { tz: configForm.timezoneCustom }) }}</div>
                    <div class="form-sub-input" v-if="configForm.timezone==='自定义'">
                      <el-select  v-model="configForm.timezoneCustom" :placeholder="$t('session.config.timezonePlaceholder')">
                        <el-option v-for="item  in timezoneList" :key="item.value" :label="item.label" :value="item.value">
                          {{ item.label }}
                        </el-option>
                      </el-select>
                    </div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.geolocation')">
                  <div class="flex-column">
                  <el-radio-group v-model="configForm.geolocation">
                    <el-radio-button label="询问">{{ $t('session.options.ask') }}</el-radio-button>
                    <el-radio-button label="禁止">{{ $t('session.options.block') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.geolocation==='询问'">{{ $t('session.config.geolocationDescAsk') }}</div>
                   <div class="form-sub-tip"  v-if="configForm.geolocation==='禁止'">{{ $t('session.config.geolocationDescDisabled') }}</div>
                  <div class="switch-inline" v-if="configForm.geolocation== '询问'  ">
                    <el-switch v-model="configForm.geolocationCustom"></el-switch>
                    <span>{{ $t('session.config.geolocationIP') }}</span>
                  </div>

                  <div class="form-sub-tip" v-if="configForm.geolocation === '询问' && configForm.geolocationCustom && configForm.geolocationLatitude">
                    {{ $t('session.config.geolocationDetected', { lat: configForm.geolocationLatitude, lng: configForm.geolocationLongitude }) }}
                  </div>
                  
                  <div class="geolocation-custom-container" v-if="configForm.geolocation === '询问' && !configForm.geolocationCustom">
                    <div class="geo-input-row">
                      <span class="geo-label"><span class="required-star">*</span>{{ $t('session.config.latLong') }}</span>
                      <el-input v-model="configForm.geolocationLatitude" :placeholder="$t('session.config.latitude')" style="width: 120px;"></el-input>
                      <el-input v-model="configForm.geolocationLongitude" :placeholder="$t('session.config.longitude')" style="width: 120px; margin-left:12px"></el-input>
                    </div>
                    <div class="geo-input-row" style="margin-top: 12px">
                      <span class="geo-label">{{ $t('session.config.accuracy') }}</span>
                      <el-input v-model="configForm.geolocationAccuracy" :placeholder="$t('session.config.accuracy')" style="width: 120px;"></el-input>
                    </div>
                    <div class="geo-tip">{{ $t('session.config.geoRangeTip') }}</div>
                  </div>

                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.language')">
                   <div class="flex-column">
                  <el-radio-group v-model="configForm.language">
                    <el-radio-button label="基于IP">{{ $t('session.options.basedOnIP') }}</el-radio-button>
                    <el-radio-button label="自定义">{{ $t('session.options.custom') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.language === '基于IP' && configForm.languageCustom">{{ configForm.languageCustom }}</div>
                  <div class="form-sub-tip" v-else></div>
                  <div v-if="configForm.language === '自定义'" class="language-custom-wrapper">
                    <div class="language-box">
                      <div v-for="(lang, index) in configForm.languages" :key="index" class="language-item">
                        <span>{{ getLanguageDisplayName(lang) }}</span>
                        <el-dropdown trigger="hover" @command="(cmd) => handleLanguageCommand(cmd, index)">
                          <div class="more-icon-wrapper">
                            <i class="iconfont icon-more-v"></i>
                          </div>
                          <template #dropdown>
                            <el-dropdown-menu class="language-dropdown-menu">
                              <el-dropdown-item command="top">{{ $t('session.config.moveToTop') }}</el-dropdown-item>
                              <el-dropdown-item command="up">{{ $t('session.config.moveUp') }}</el-dropdown-item>
                              <el-dropdown-item command="down">{{ $t('session.config.moveDown') }}</el-dropdown-item>
                              <el-dropdown-item command="delete" class="delete-item">{{ $t('session.config.delete') }}</el-dropdown-item>
                            </el-dropdown-menu>
                          </template>
                        </el-dropdown>
                      </div>
                    </div>
                    <div class="add-language-btn" @click="addLanguage">{{ $t('session.config.addLanguage') }}</div>
                  </div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.resolution')">
                   <div class="flex-column">
                  <el-radio-group v-model="configForm.resolution" class="resolution-radio-group">
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                    <el-radio-button label="自定义">{{ $t('session.options.custom') }}</el-radio-button>
                  </el-radio-group>
                   <div class="form-sub-tip"  v-if="configForm.resolution==='真实'">{{ $t('session.config.resolutionReal') }}</div>
                  <div v-if="configForm.resolution === '自定义'" class="resolution-custom-row">
                    <el-select
                      v-model="currentResolution"
                      filterable
                      allow-create
                      default-first-option
                      :placeholder="$t('session.config.resolutionPlaceholder')"
                      class="resolution-select"
                    >
                      <el-option
                        v-for="item in resolutionOptions"
                        :key="item"
                        :label="item"
                        :value="item"
                      />
                    </el-select>
                    <span class="refresh-icon-resolution" @click="handleRefreshResolution">
                      <i class="iconfont icon-refresh"></i>
                    </span>
                  </div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.font')">
                  <div class="flex-column">
                    <div class="flex-row-center">
                      <el-radio-group v-model="configForm.font">
                        <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                        <el-radio-button label="自定义">{{ $t('session.options.custom') }}</el-radio-button>
                      </el-radio-group>
                      <span class="refresh-icon-font" @click="handleRefreshFonts">
                        <i class="iconfont icon-refresh"></i>
                      </span>
                    </div>
                    <div class="form-sub-tip" v-if="configForm.font==='真实'">{{ $t('session.config.fontReal') }}</div>
                    
                    <div v-if="configForm.font === '自定义'" class="font-custom-wrapper">
                      <div class="font-display-box">
                        {{ configForm.fontCustom || $t('session.config.fontEmptyTip') }}
                      </div>
                      <div class="edit-font-link" @click="handleEditFonts">{{ $t('session.config.editFont') }}</div>
                    </div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.canvas')">
                   <div class="flex-column">
                  <el-radio-group v-model="configForm.canvas">
                    <el-radio-button label="噪音">{{ $t('session.options.noise') }}</el-radio-button>
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.canvas==='噪音'" >{{ $t('session.config.canvasDescNoise') }}</div>
                   <div class="form-sub-tip" v-if="configForm.canvas==='真实'">{{ $t('session.config.canvasDescReal') }}</div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.audioContext')">
                  <div class="flex-column">
                  <el-radio-group v-model="configForm.audioContext">
                    <el-radio-button label="噪音">{{ $t('session.options.noise') }}</el-radio-button>
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.audioContext==='噪音'">{{ $t('session.config.audioContextDescNoise') }}</div>
                    <div class="form-sub-tip" v-if="configForm.audioContext==='真实'">{{ $t('session.config.audioContextDescReal') }}</div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.mediaDevices')">
                  <div class="flex-column">
                  <el-radio-group v-model="configForm.mediaDevices">
                    <el-radio-button label="噪音">{{ $t('session.options.noise') }}</el-radio-button>
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.mediaDevices==='噪音'">{{ $t('session.config.mediaDevicesDescNoise') }}</div>
                   <div class="form-sub-tip" v-if="configForm.mediaDevices==='真实'">{{ $t('session.config.mediaDevicesDescReal') }}</div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.clientRects')">
                   <div class="flex-column">
                  <el-radio-group v-model="configForm.clientRects">
                    <el-radio-button label="噪音">{{ $t('session.options.noise') }}</el-radio-button>
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.clientRects==='噪音'">{{ $t('session.config.clientRectsDescNoise') }}</div>
                    <div class="form-sub-tip" v-if="configForm.clientRects==='真实'">{{ $t('session.config.clientRectsDescReal') }}</div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.speechVoices')">
                  <div class="flex-column">
                  <el-radio-group v-model="configForm.speechVoices">
                    <el-radio-button label="隐私">{{ $t('session.options.privacy') }}</el-radio-button>
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.speechVoices==='隐私'" >{{ $t('session.config.speechVoicesDescPrivacy') }}</div>
                   <div class="form-sub-tip" v-if="configForm.speechVoices==='真实'" >{{ $t('session.config.speechVoicesDescReal') }}</div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.cpuCores')">
                  <div class="flex-column">
                  <el-radio-group v-model="configForm.cpuCores">
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                    <el-radio-button label="自定义">{{ $t('session.options.custom') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.cpuCores==='真实'">{{ $t('session.config.cpuCoresReal', { cores: $t('session.status.detecting') }) }}</div>
                  <div class="form-sub-tip"  v-if="configForm.cpuCores==='自定义'">{{ $t('session.config.cpuCoresCustom') }}</div>

                  </div>
                </el-form-item>
                
                <el-form-item label="" v-if="configForm.cpuCores === '自定义'">
                  <el-select v-model="configForm.cpuCoresCustom" :placeholder="$t('session.config.cpuCoresPlaceholder')">
                    <el-option v-for="item  in cpuCoresOptions" :key="item.value" :label="item.label" :value="item.value"></el-option>
                  </el-select>
                </el-form-item>

                <el-form-item :label="$t('session.config.memory')">
                  <div class="flex-column">
                   
                  <el-radio-group v-model="configForm.memory">
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                    <el-radio-button label="自定义">{{ $t('session.options.custom') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.memory==='真实'">{{ $t('session.config.memoryReal', { memory: $t('session.status.detecting') }) }}</div>
                     <div class="form-sub-tip" v-if="configForm.memory==='自定义'">{{ $t('session.config.memoryCustom') }}</div>
                  </div>
                </el-form-item>
                
                <el-form-item :label="$t('session.config.memorySize')" v-if="configForm.memory === '自定义'">
                  <el-select v-model="configForm.memoryCustom" :placeholder="$t('session.config.memoryPlaceholder')">
                    <el-option v-for="item in memoryOptions" :key="item.value" :label="item.label" :value="item.value"></el-option>
                  </el-select>
                </el-form-item>

                <el-form-item :label="$t('session.config.doNotTrack')">
                   <div class="flex-column">
                  <el-radio-group v-model="configForm.doNotTrack">
                    <el-radio-button :label="true">{{ $t('session.options.on') }}</el-radio-button>
                    <el-radio-button :label="false">{{ $t('session.options.off') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.doNotTrack===true">{{ $t('session.config.doNotTrackDescOn') }}</div>
                   <div class="form-sub-tip" v-if="configForm.doNotTrack===false">{{ $t('session.config.doNotTrackDescOff') }}</div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.screen')">
                   <div class="flex-column">
                  <el-radio-group v-model="configForm.screen">
                    <el-radio-button label="噪音">{{ $t('session.options.noise') }}</el-radio-button>
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip">{{ $t('session.config.screenDesc') }}</div>
                  </div>
                </el-form-item>
                    <el-form-item :label="$t('session.config.bluetooth')">
                      
                       <div class="flex-column">
                  <el-radio-group v-model="configForm.Bluetooth">
                    <el-radio-button label="隐私">{{ $t('session.options.privacy') }}</el-radio-button>
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.Bluetooth==='隐私'">{{ $t('session.config.bluetoothDescPrivacy') }}</div>
                   <div class="form-sub-tip" v-if="configForm.Bluetooth==='真实'">{{ configForm.BluetoothCustom }}</div>
                   </div>
                </el-form-item>
                <el-form-item :label="$t('session.config.battery')">
               
                   <div class="flex-column">
                  <el-radio-group v-model="configForm.battery">
                    <el-radio-button label="隐私">{{ $t('session.options.privacy') }}</el-radio-button>
                    <el-radio-button label="真实">{{ $t('session.options.real') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.battery==='隐私'">{{ $t('session.config.batteryDescPrivacy') }}</div>
                   <div class="form-sub-tip" v-if="configForm.battery==='真实'">{{ configForm.batteryCustom }}</div>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.portScan')">
                   <div class="flex-column">
                  <el-radio-group v-model="configForm.portScanProtection">
                    <el-radio-button :label="true">{{ $t('session.options.on') }}</el-radio-button>
                    <el-radio-button :label="false">{{ $t('session.options.off') }}</el-radio-button>
                  </el-radio-group>
                  <div class="form-sub-tip" v-if="configForm.portScanProtection">{{ $t('session.config.portScanDescOn') }}</div>
                   <div class="form-sub-tip" v-if="!configForm.portScanProtection">{{ $t('session.config.portScanDescOff') }}</div>
                    <el-input type="textarea" v-if="configForm.portScanProtection" :rows="3" v-model="configForm.portScanProtectionCustom" :placeholder="$t('session.config.portScanPlaceholder')"></el-input>
                  </div>
                </el-form-item>

                <el-form-item :label="$t('session.config.cookie')">
                  <el-input type="textarea" :rows="3" v-model="configForm.cookie" :placeholder="$t('session.config.cookiePlaceholder')"></el-input>
                </el-form-item>
              </el-form>
            </div>
          </el-tab-pane>

          <el-tab-pane :label="$t('session.tabs.proxy')" name="proxy">
            <div class="scroll-area">
              <el-form :model="configForm" label-width="120px" label-position="left">
                <el-form-item :label="$t('session.config.proxySwitch')">
                  <el-switch
                    v-model="configForm.proxyStatus"
                    active-value="true"
                    inactive-value="false"
                  ></el-switch>
                </el-form-item>
                <el-form-item :label="$t('session.config.selectProxy')">
                  <el-select v-model="configForm.proxy" :placeholder="$t('session.config.selectProxyPlaceholder')" style="width: 100%">
                    <el-option label="No Proxy" value="noProxy"></el-option>
                    <el-option label="HTTP" value="http"></el-option>
                    <el-option label="HTTPS" value="https"></el-option>
                    <el-option label="SOCKS5" value="socks5"></el-option>
                  </el-select>
                </el-form-item>
                <el-form-item :label="$t('session.config.host')">
                  <el-input v-model="configForm.host" :placeholder="$t('session.config.hostPlaceholder')"></el-input>
                </el-form-item>
                <el-form-item :label="$t('session.config.port')">
                  <el-input v-model="configForm.port" :placeholder="$t('session.config.portPlaceholder')"></el-input>
                </el-form-item>
                <el-form-item :label="$t('session.config.username')">
                  <el-input v-model="configForm.username" :placeholder="$t('session.config.usernamePlaceholder')"></el-input>
                </el-form-item>
                <el-form-item :label="$t('session.config.password')">
                  <el-input type="password" v-model="configForm.password" :placeholder="$t('session.config.passwordPlaceholder')" show-password></el-input>
                </el-form-item>
                <el-form-item :label="$t('session.config.smartFill')">
                  <el-input
                    v-model="proxySmartFill"
                    :placeholder="$t('session.config.smartFillPlaceholder')"
                    @blur="onProxySmartFillBlur"
                  ></el-input>
                </el-form-item>

                <el-form-item label="通道检测">
                  <div class="network-check-col">
                    <!-- 按钮栏独立：简易 / 深度 / 本地互不嵌套 -->
                    <div class="network-check-actions">
                      <el-button type="primary" :loading="proxyNetSimpleLoading" @click="runProxyNetSimpleCheck">
                        代理网络检测
                      </el-button>
                      <el-button
                        v-if="SHOW_PROXY_NET_DEEP"
                        type="primary"
                        :loading="proxyNetCheckLoading"
                        @click="runProxyNetCheck"
                      >
                        代理网络深度检测
                      </el-button>
                      <el-button :loading="currentNetworkLoading" @click="runCurrentNetworkInfo">
                        本地网络检测
                      </el-button>
                    </div>
                    <ProxyNetCheckSimplePanel
                      hide-run
                      :loading="proxyNetSimpleLoading"
                      :started="proxyNetSimpleStarted"
                      :result="proxyNetSimpleResult"
                      :platform-label="proxyNetSimpleResult?.platformLabel || proxyNetSimplePlatformLabel"
                    />
                    <ProxyNetCheckDeepPanel
                      v-if="SHOW_PROXY_NET_DEEP"
                      hide-actions
                      :show-deep-check="true"
                      :loading="proxyNetCheckLoading"
                      :started="proxyNetCheckStarted"
                      :steps="proxyNetCheckSteps"
                      :summary="proxyNetCheckSummary"
                      :current-step-id="proxyNetCheckCurrentId"
                      :proxy-label="proxyNetCheckProxyLabel"
                      :target-url="proxyNetCheckTargetUrl"
                      :system-proxy-url="proxyNetCheckSystemProxy"
                      @run="runProxyNetCheck"
                    />
                    <div v-if="networkCheckResultText" class="network-check-result-box network-check-result-box--local">
                      <pre class="network-check-result-pre">{{ networkCheckResultText }}</pre>
                    </div>
                  </div>
                </el-form-item>

                
              </el-form>
            </div>
          </el-tab-pane>

          <!-- <el-tab-pane label="协议号登录" name="protocol">
            <div class="scroll-area empty-state">
              <el-empty description="协议号登录配置暂未启用"></el-empty>
            </div>
          </el-tab-pane> -->
        </el-tabs>
      </div>

      <!-- Right Column: Fingerprint Overview -->
      <div class="overview-section">
        <div class="overview-header">
           <span class="overview-title">{{ $t('session.config.overviewTitle') }}</span>
           <div class="header-actions">
             <el-button type="primary" class="detect-btn" @click="detectFingerprint" size="small" round>
              <i class="iconfont icon-search" style="margin-right: 8px;"></i>
              <span>{{ $t('session.config.detectBtn') }}</span>
             </el-button>
             <el-button type="warning" class="detect-btn" @click="detectChineseFingerprint" size="small" round>
              <i class="iconfont icon-search" style="margin-right: 8px;"></i>
              <span>{{ $t('session.config.chineseDetectBtn') }}</span>
             </el-button>
             <el-button type="success" class="generate-btn" @click="generateFingerprint" size="small" round> 
              <i class="iconfont icon-fingerprint" style="margin-right: 15px;"></i>
              <span>{{ $t('session.config.generateBtn') }}</span>
              </el-button>
           </div>
        </div>
        <div class="overview-list">
          <div class="overview-item">
            <span class="label">{{ $t('session.config.browser') }}</span>
            <span class="value">{{ configForm.browser }} ({{ $t('session.config.browserCore') }})</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.userAgent') }}</span>
            <div class="value ua-value">{{ configForm.userAgent }}</div>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.os') }}</span>
            <span class="value">{{ configForm.os }}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.webglMetadata') }}</span>
            <span class="value text-success" v-if="configForm.webglMetadata === '真实'">{{ $t('session.options.real') }}</span>
            <span class="value text-warning" v-else-if="configForm.webglMetadata === '关闭硬件加速'">{{ $t('session.config.webglClose') }}</span>
            <span class="value text-primary" v-else-if="configForm.webglMetadata === '自定义'">{{ $t('session.options.custom') }}</span>
          </div>
          <div class="overview-item" v-if="configForm.webglMetadata === '自定义'">
            <span class="label">{{ $t('session.config.webglVendor') }}</span>
            <span class="value text-primary">{{ configForm.webglVendor }}</span>
          </div>
          <div class="overview-item" v-if="configForm.webglMetadata === '自定义'">
            <span class="label">{{ $t('session.config.webglRenderer') }}</span>
            <span class="value text-primary">{{ configForm.webglRenderer }}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.webglImage') }}</span>
            <span class="value text-success">{{configForm.webglImage==='真实' ? $t('session.options.real') : $t('session.options.noise')}}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.webgpu') }}</span>
            <span class="value text-success">{{configForm.webgpu === '真实' ? $t('session.options.real') : (configForm.webgpu === '禁用' ? $t('session.options.disabled') : $t('session.config.webgpuDescWebGL'))}}</span>
          </div>
          <div class="overview-item" v-if="configForm.webgpu === '真实' && configForm.webgpuCustom">
            <span class="label">{{ $t('session.config.webgpuDetail') }}</span>
            <span class="value text-primary">{{ configForm.webgpuCustom }}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.webrtc') }}</span>
            <span class="value text-success">{{configForm.webrtc === '真实' ? $t('session.options.real') : (configForm.webrtc === '禁用' ? $t('session.options.disabled') : $t('session.options.replace')) }}</span>
          </div>
          <div class="overview-item" v-if="(configForm.webrtc === '替换' || configForm.webrtc === '真实') && configForm.webrtcCustom">
            <span class="label">WebRTC IP</span>
            <span class="value text-primary">{{ configForm.webrtcCustom }}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.timezone') }}</span>
            <span class="value text-success">{{configForm.timezone==='自定义' ? $t('session.options.replace'): (configForm.timezone==='基于IP' ? $t('session.options.basedOnIP') : $t('session.options.real')) }}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.geolocation') }}</span>
            <span class="value text-success">{{ $t('session.config.geolocationIPShort', { val: configForm.geolocation==='询问' ? $t('session.options.ask') : $t('session.options.block') }) }}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.language') }}</span>
            <span class="value text-success">{{configForm.language==='自定义' ? $t('session.options.replace'): $t('session.options.basedOnIP') }}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.resolution') }}</span>
            <span class="value text-success">{{configForm.resolution==='真实' ? $t('session.options.real') : currentResolution }}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.font') }}</span>
            <span class="value text-success">{{configForm.font==='自定义' ? $t('session.options.replace'): $t('session.options.real') }}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.canvas') }}</span>
            <span class="value text-success">{{configForm.canvas === '真实' ? $t('session.options.real') : $t('session.options.noise')}}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.audioContext') }}</span>
            <span class="value text-success">{{configForm.audioContext === '真实' ? $t('session.options.real') : $t('session.options.noise')}}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.mediaDevices') }}</span>
            <span class="value text-success">{{configForm.mediaDevices === '真实' ? $t('session.options.real') : $t('session.options.noise')}}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.clientRects') }}</span>
            <span class="value text-success">{{configForm.clientRects === '真实' ? $t('session.options.real') : $t('session.options.noise')}}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.speechVoices') }}</span>
            <span class="value text-success">{{configForm.speechVoices === '真实' ? $t('session.options.real') : $t('session.options.privacy')}}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.cpuCores') }}</span>
            <span class="value text-primary">{{configForm.cpuCores==='真实' ? $t('session.options.real') : configForm.cpuCoresCustom + ' ' + $t('session.options.coresShort') }}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.memory') }}</span>
            <span class="value text-primary">{{configForm.memory==='真实' ? $t('session.options.real') : configForm.memoryCustom + ' GB' }}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.doNotTrack') }}</span>
            <span class="value">{{configForm.doNotTrack ? $t('session.options.on') : $t('session.options.off') }}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.bluetooth') }}</span>
            <span class="value text-success">{{configForm.Bluetooth==='真实' ? $t('session.options.real') : $t('session.options.privacy')}}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.battery') }}</span>
            <span class="value text-success">{{configForm.battery==='真实' ? $t('session.options.real') : $t('session.options.privacy')}}</span>
          </div>
          <div class="overview-item">
            <span class="label">{{ $t('session.config.portScan') }}</span>
            <span class="value">{{configForm.portScanProtection ? $t('session.options.on') : $t('session.options.off') }}</span>
          </div>
        </div>
      </div>
    </div>

    <div class="settings-footer">
      <el-button @click="cancelClick">{{ $t('session.buttons.cancel') }}</el-button>
      <el-button
        type="success"
        class="launch-btn"
        :loading="confirmSubmitting"
        :disabled="confirmSubmitting"
        @click="confirmClick"
      >
        {{ $t('session.buttons.confirmLaunch') }}
      </el-button>
    </div>

    <!-- 添加语言弹窗 -->
    <el-dialog
      v-model="addLanguageVisible"
      :title="$t('session.config.addLanguage')"
      width="500px"
      class="custom-language-dialog"
      :show-close="true"
      append-to-body
    >
      <div class="dialog-content">
        <el-input
          v-model="languageSearchQuery"
          :placeholder="$t('session.config.searchPlaceholder')"
          class="language-search"
          clearable
        >
          <template #prefix>
            <i class="iconfont icon-search"></i>
          </template>
        </el-input>
        <div class="language-scroll-area">
          <el-checkbox-group v-model="selectedLanguagesInDialog">
            <div v-for="lang in filteredLanguages" :key="lang.code || lang.displayName" class="language-selection-item">
              <el-checkbox :label="lang.code || lang.displayName">{{ lang.displayName || lang.code }}</el-checkbox>
            </div>
          </el-checkbox-group>
        </div>
      </div>
      <template #footer>
        <div class="dialog-footer">
          <el-button @click="addLanguageVisible = false">{{ $t('session.buttons.cancel') }}</el-button>
          <el-button type="success" class="confirm-btn" @click="confirmAddLanguage">{{ $t('session.buttons.confirm') }}</el-button>
        </div>
      </template>
    </el-dialog>

    <!-- 编辑字体弹窗 -->
    <el-dialog
      v-model="fontDialogVisible"
      :title="$t('session.config.editFont')"
      width="500px"
      class="custom-language-dialog"
      :show-close="true"
      append-to-body
    >
      <div class="dialog-content">
        <el-input
          v-model="fontSearchQuery"
          :placeholder="$t('session.config.searchPlaceholder')"
          class="language-search"
          clearable
        >
          <template #prefix>
            <i class="iconfont icon-search"></i>
          </template>
        </el-input>
        <div class="language-scroll-area">
          <el-checkbox-group v-model="selectedFontsInDialog">
            <div v-for="font in filteredFonts" :key="font" class="language-selection-item">
              <el-checkbox :label="font">{{ font }}</el-checkbox>
            </div>
          </el-checkbox-group>
        </div>
      </div>
      <template #footer>
        <div class="dialog-footer">
          <el-button @click="fontDialogVisible = false">{{ $t('session.buttons.cancel') }}</el-button>
          <el-button type="success" class="confirm-btn" @click="confirmEditFont">{{ $t('session.buttons.confirm') }}</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.settings-container {
  width: 100%;
  max-width: 95vw;
  background: #fff;
  border-radius: 8px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  height: 100%;
  margin: 0 auto;
}

.settings-content {
  flex: 1;
  display: flex;
  overflow: hidden;
  height: 0; /* 强制 flex 子元素在溢出时正确显示滚动条 */
}

.settings-header {
  padding: 5px 24px;
  border-bottom: 1px solid #f0f0f0;
}

.settings-basic-strip {
  padding: 12px 24px;
  background: #fff;
  flex-shrink: 0;
  border-bottom: 1px solid #f3f4f6;
}

.session-name-row {
  width: min(760px, 100%);
  margin: 0 auto;
  display: flex;
  align-items: center;
  gap: 14px;
}

.session-name-inline-label {
  flex-shrink: 0;
  min-width: 72px;
  font-size: 14px;
  font-weight: 500;
  color: #303133;
}

.session-name-inline-input {
  flex: 1;
  min-width: 0;
}

.session-name-inline-input :deep(.el-input__wrapper) {
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 0 0 1px rgb(216, 220, 224) inset !important;
}

.header-title {
  font-size: 16px;
  font-weight: 500;
  color: #333;
}

.settings-content {
  flex: 1;
  display: flex;
  overflow: hidden;
}

/* Left Section */
.config-section {
  flex: 1.6;
  border-right: 1px solid #f0f0f0;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.custom-tabs {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

:deep(.el-tabs__content) {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  height: 0;
}

:deep(.el-tab-pane) {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

:deep(.el-tabs__header) {
  margin: 0;
  padding: 0 24px;
}

:deep(.el-tabs__nav-wrap::after) {
  height: 1px;
  background-color: #f0f0f0;
}

:deep(.el-tabs__item) {
  height: 50px;
  line-height: 50px;
  font-size: 14px;
}

:deep(.el-tabs__active-bar) {
  background-color: #2ed36a; 
}

:deep(.el-tabs__item.is-active) {
  color: #2ed36a;
  font-weight: 500;
}

.scroll-area {
  padding: 24px;
  overflow-y: auto;
  flex: 1;
}

.overview-list {
  overflow-y: auto;
  flex: 1;
  height: 0; /* 允许 flex 容器内的滚动条正常工作 */
}

.scroll-area::-webkit-scrollbar {
  width: 4px;
}

.scroll-area::-webkit-scrollbar-thumb {
  background: #e5e5e5;
  border-radius: 2px;
}
.flex-column { 
  display: flex;
  flex-direction: column;
  text-align: left;
}
.ua-form-wrap {
  width: 100%;
  margin-bottom: 4px;
  text-align: left;
}
.ua-generate-btns {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-left: 14px;
  align-items: stretch;
}
.ua-generate-btns :deep(.el-button) {
  width: 99px;
  height: 32px;
  margin: 0;
}
.fex-row-textarea{ 
  width: 100%;
  display: flex;
  flex-direction: row;
  align-items: flex-start;
}
.ua-textarea-main {
  flex: 1;
  min-width: 0;
}
.ua-tip {
  margin-top: 10px;
  line-height: 1.5;
  text-align: left;
  align-self: flex-start;
  width: 100%;
}
.form-box { 
  border: 1px solid #d9d9d9;
  display: flex;
  flex-direction: column;
  margin-left: 120px;
  margin-bottom: 16px;
  padding: 12px 12px 0;
  border-radius: 8px
}
.flex-row { 
  display: flex;
  flex-direction: row;
  width: 100%;
}
.refresh-icon { 
  width: 24px;
  height: 24px;
  margin-left: 12px;
  cursor: pointer;
  color: #409EFF;
}
.item-label { 
  width: 70px;
  text-align: left;
}
/* Form Styles */
.form-sub-input { 
  margin: 12px 0;
}
.refresh-icon-font {
  margin-left: 12px;
  cursor: pointer;
  color: #409EFF;
  display: flex;
  align-items: center;
}
.flex-row-center {
  display: flex;
  flex-direction: row;
  align-items: center;
}
.form-sub-tip {
  font-size: 12px;
  color: #999;
  margin-top: 4px;
  line-height: 1.4;
}

.switch-inline {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  font-size: 13px;
  color: #666;
}

.radio-content {
    display: flex;
    align-items: center;
    gap: 6px;
}

.language-custom-wrapper {
  margin-top: 12px;
}

.language-box {
  border: 1px solid #d9d9d9;
  border-radius: 8px;
  background-color: #fff;
  overflow: hidden;
  width: 100%;
}

.language-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 1px solid #f0f0f0;
  font-size: 14px;
  color: #333;
}

.language-item:last-child {
  border-bottom: none;
}

.language-item i {
  color: #999;
  font-size: 16px;
}

.more-icon-wrapper {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.2s;
}

.more-icon-wrapper:hover {
  background-color: #f2f2f2;
}

.language-dropdown-menu :deep(.delete-item) {
  color: #ff4d4f !important;
}

.language-dropdown-menu :deep(.el-dropdown-menu__item) {
  padding: 8px 20px;
  font-size: 14px;
}

.add-language-btn {
  margin-top: 8px;
  color: #3b5998;
  font-size: 14px;
  cursor: pointer;
  display: inline-block;
  text-decoration: none;
}

.add-language-btn:hover {
  text-decoration: underline;
}

.font-custom-wrapper {
  margin-top: 12px;
  width: 100%;
}

.font-display-box {
  background: #f5f7fa;
  border: 1px solid #e4e7ed;
  border-radius: 8px;
  padding: 12px;
  color: #909399;
  font-size: 13px;
  line-height: 1.6;
  max-height: 120px;
  overflow-y: auto;
  word-break: break-all;
}

.edit-font-link {
  color: #3b5998;
  font-size: 13px;
  cursor: pointer;
  margin-top: 8px;
  display: inline-block;
}

.edit-font-link:hover {
  text-decoration: underline;
}

/* Add Language Dialog Styles */
.custom-language-dialog :deep(.el-dialog__header) {
  padding: 20px 24px;
  margin-right: 0;
  border-bottom: 1px solid #f0f0f0;
}

.resolution-custom-row {
  margin-top: 12px;
  display: flex;
  align-items: center;
  gap: 12px;
}

.resolution-select {
  flex: 1;
}

.refresh-icon-resolution {
  cursor: pointer;
  color: #409EFF;
  display: flex;
  align-items: center;
  font-size: 18px;
}

/* 1:1 Green Theme Recreation */
:deep(.resolution-radio-group .el-radio-button__orig-radio:checked + .el-radio-button__inner) {
  background-color: #2ed36a !important;
  border-color: #2ed36a !important;
  box-shadow: -1px 0 0 0 #2ed36a !important;
  color: #fff !important;
}

:deep(.resolution-select .el-input__wrapper) {
  border: 1px solid #2ed36a !important;
  box-shadow: none !important;
}

:deep(.resolution-select .el-input__wrapper.is-focus) {
  box-shadow: 0 0 0 1px #2ed36a inset !important;
}

.custom-language-dialog :deep(.el-dialog__title) {
  font-size: 18px;
  font-weight: 500;
  color: #333;
}

.dialog-content {
  padding: 0;
}

.language-search {
  margin-bottom: 16px;
}

.language-search :deep(.el-input__wrapper) {
  border-radius: 4px;
  background-color: #fff;
}

.language-scroll-area {
  max-height: 400px;
  overflow-y: auto;
  padding: 4px 0;
}

.language-scroll-area::-webkit-scrollbar {
  width: 6px;
}

.language-scroll-area::-webkit-scrollbar-thumb {
  background: #ccc;
  border-radius: 3px;
}

.language-selection-item {
  padding: 8px 0;
}

.language-selection-item :deep(.el-checkbox) {
  width: 100%;
  height: 32px;
  display: flex;
  align-items: center;
}

.language-selection-item :deep(.el-checkbox__label) {
  font-size: 14px;
  color: #333;
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding-top: 20px;
}

.confirm-btn {
  background-color: #2ba471 !important;
  border-color: #2ba471 !important;
}

/* Right Section */
.overview-section {
  flex: 1;
  background-color: #f9fbfb;
  display: flex;
  flex-direction: column;
  padding: 20px 24px;
}

.overview-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
}

.header-actions {
  display: flex;
  gap: 12px;
  align-items: center;
}

.overview-title {
  background-color: #e8f3ee;
  color: #2ba471;
  padding: 4px 12px;
  border-radius: 4px;
  font-size: 14px;
  font-weight: 500;
}
.generate-btn { 
  padding: 18 !important ;
  border-radius: 8px;
  background-color: #2ed36a;
}
.detect-btn {
  border-radius: 8px;
  background-color: #409EFF;
}
.overview-list {
  overflow-y: auto;
  flex: 1;
}

.overview-list::-webkit-scrollbar {
  width: 4px;
}

.overview-list::-webkit-scrollbar-thumb {
  background: #e5e5e5;
  border-radius: 2px;
}

.overview-item {
  display: flex;
  justify-content: space-between;
  padding: 10px 0;
  font-size: 13px;
  border-bottom: 1px dashed #eee;
}

.overview-item:last-child {
  border-bottom: none;
}

.overview-item .label {
  color: #888;
  flex-shrink: 0;
}

.overview-item .value {
  color: #333;
  text-align: right;
  padding-left: 12px;
  word-break: break-all;
}

.ua-value {
    font-size: 11px;
    line-height: 1.4;
    color: #666 !important;
}

.text-success {
  color: #2ba471 !important;
}

.text-primary {
    color: #409EFF !important;
}

/* Footer */
.settings-footer {
  padding: 16px 24px;
  border-top: 1px solid #f0f0f0;
  display: flex;
  justify-content: center;
  gap: 12px;
}

.launch-btn {
  background-color: #2ed36a !important;
  border-color: #2ed36a !important;
  padding: 0 40px;
}

.empty-state {
    display: flex;
    justify-content: center;
    align-items: center;
    height: 100%;
}

.browser-url-page {
  min-height: 100%;
  padding: 24px 28px 40px;
  box-sizing: border-box;
}

.browser-url-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0px 16px 36px;
} 

.browser-url-search {
  width: min(640px, 100%);
}

.browser-url-search :deep(.el-input__wrapper) {
  min-height: 48px;
  padding: 4px 18px;
  border-radius: 999px;
  box-shadow: 0 2px 8px rgba(32, 33, 36, 0.12);
}

.browser-url-tip {
  margin: 14px 0 0;
  color: #70757a;
  font-size: 13px;
  text-align: center;
}

.browser-url-shortcuts {
  max-width: 980px;
  margin: 0 auto;
}

.shortcut-group + .shortcut-group {
  margin-top: 28px;
}

.shortcut-group-title {
  margin: 0 0 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid #eef0f3;
  color: #3c4043;
  font-size: 14px;
  font-weight: 600;
}

.shortcut-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 10px;
}

.shortcut-item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 12px 14px;
  border: 1px solid #e8eaed;
  border-radius: 12px;
  background: #fff;
  text-align: left;
  cursor: pointer;
  transition: border-color .2s ease, box-shadow .2s ease, transform .2s ease;
}

.shortcut-item:hover {
  border-color: #5b6ef5;
  box-shadow: 0 4px 14px rgba(91, 110, 245, 0.12);
  transform: translateY(-1px);
}

.shortcut-item.is-selected {
  border-color: #5b6ef5;
  background: #f4f6ff;
  box-shadow: 0 4px 14px rgba(91, 110, 245, 0.12);
}

.shortcut-item.is-selected:hover {
  transform: translateY(-1px);
}

.shortcut-name {
  color: #202124;
  font-size: 14px;
  font-weight: 600;
}

.shortcut-host {
  color: #5b6ef5;
  font-size: 12px;
}

.shortcut-desc {
  color: #70757a;
  font-size: 12px;
  line-height: 1.2;
}

/* Geolocation Custom Styles */
.geolocation-custom-container {
  margin-top: 12px;
  padding: 16px;
  border: 1px solid #eef2f2;
  border-radius: 8px;
  background-color: #fff;
}

.geo-input-row {
  display: flex;
  align-items: center;
}

.geo-label {
  width: 80px;
  font-size: 14px;
  color: #333;
}

.required-star {
  color: #f56c6c;
  margin-right: 4px;
}

.geo-tip {
  margin-left: 80px;
  margin-top: 4px;
  font-size: 12px;
  color: #999;
}

.geolocation-custom-container :deep(.el-input__wrapper) {
  border-radius: 6px;
  background-color: #fcfdfe;
}

.network-check-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.network-check-col {
  width: 100%;
  max-width: 100%;
}
.network-check-result-box {
  margin-top: 12px;
  min-height: 72px;
  padding: 12px 14px;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  box-sizing: border-box;
  text-align: left;
}
.network-check-result-box--local {
  min-height: auto;
  margin-top: 10px;
}
.network-check-result-pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 14px;
  line-height: 1.65;
  font-family: ui-monospace, 'Segoe UI', system-ui, sans-serif;
  color: var(--el-text-color-primary);
  text-align: left;
}
.network-check-result-hint {
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  line-height: 1.5;
  text-align: left;
}
</style>