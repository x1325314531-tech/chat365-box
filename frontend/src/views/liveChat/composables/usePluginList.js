import { getPluginPageList } from '@/api/box/imService';
import { getToken } from '@/utils/auth';

const mergePluginList = (currentList = [], nextList = []) => {
  const map = new Map();
  [...currentList, ...nextList].forEach((item) => {
    if (item?.id == null) return;
    map.set(String(item.id), item);
  });
  return Array.from(map.values());
};

export function usePluginList({
  activePluginId,
  clearActiveConversation,
  defaultAvatar,
  fromId,
  fromType,
  isMaximized,
  pluginPagination,
  plugins,
  resolveSessionListParams,
} = {}) {
  const getPluginConfig = (item) => {
    if (!item?.configInfo) return {};
    try {
      return typeof item.configInfo === 'string' ? JSON.parse(item.configInfo) : item.configInfo;
    } catch (e) {
      return {};
    }
  };

  const getPluginPhone = (item) => {
    const config = getPluginConfig(item);
    return item.phone || item.phoneNumber || item.mobile || item.account ||
      config.phone || config.phoneNumber || config.mobile || config.account || '--';
  };

  const getPluginPlatform = (item) => {
    const config = getPluginConfig(item);
    return item.platform || config.platform || 'TalkNow';
  };

  const isPluginOnline = (item) => {
    const config = getPluginConfig(item);
    const value = item.onlineStatus ?? item.online_status ?? item.online ??
      config.onlineStatus ?? config.online_status ?? config.online;
    return value === true || value === 1 || value === '1' || value === 'true' || value === 'online';
  };

  const getPluginAvatar = (item) => {
    const config = getPluginConfig(item);
    return config.merchantLogo || defaultAvatar;
  };

  const getPluginUnreadTotal = (sessionList = []) => {
    return sessionList.reduce((total, session) => total + Number(session?.user2Unread || 0), 0);
  };

  const movePluginToFront = (pluginId) => {
    const pluginIndex = plugins.value.findIndex(item => String(item.id) === String(pluginId));
    if (pluginIndex <= 0) return;
    const nextPlugins = plugins.value.slice();
    const [selectedPlugin] = nextPlugins.splice(pluginIndex, 1);
    plugins.value = [selectedPlugin, ...nextPlugins];
  };

  const syncPluginUnreadCount = (pluginId, unreadCount) => {
    const targetPlugin = plugins.value.find(item => String(item.id) === String(pluginId));
    if (!targetPlugin) return;
    targetPlugin.unreadCount = Number(unreadCount || 0);
  };

  const adjustPluginUnreadCount = (pluginId, delta) => {
    const countDelta = Number(delta || 0);
    if (!pluginId || !countDelta) return;
    const targetPlugin = plugins.value.find(item => String(item.id) === String(pluginId));
    if (!targetPlugin) return;
    targetPlugin.unreadCount = Math.max(0, Number(targetPlugin.unreadCount || 0) + countDelta);
  };

  const loadPlugins = async ({ reset = false } = {}) => {
    if (!getToken()) return;
    if (pluginPagination.loading) return reset ? null : plugins.value;
    if (!reset && !pluginPagination.hasMore) return plugins.value;
    try {
      if (reset) {
        pluginPagination.pageNum = 1;
        pluginPagination.total = 0;
        pluginPagination.hasMore = true;
      }
      pluginPagination.loading = true;
      const params = {
        pageNum: pluginPagination.pageNum,
        pageSize: isMaximized.value ? 10 : pluginPagination.pageSize,
      };
      const res = await getPluginPageList(params);
      const data = res.data || {};
      const total = Number(res.total ?? data?.total ?? data?.totalCount ?? data?.count ?? 0);
      const pluginList = Array.isArray(data?.records) ? data.records : (Array.isArray(data) ? data : []);
      const nextPlugins = reset ? pluginList : mergePluginList(plugins.value, pluginList);
      plugins.value = nextPlugins;
      pluginPagination.total = Number.isFinite(total) ? total : 0;
      pluginPagination.hasMore = pluginPagination.total > 0
        ? nextPlugins.length < pluginPagination.total
        : pluginList.length >= pluginPagination.pageSize;
      if (pluginPagination.hasMore) {
        pluginPagination.pageNum += 1;
      }
      if (!nextPlugins.length) {
        activePluginId.value = null;
        fromType.value = '';
        fromId.value = '';
        clearActiveConversation();
        return null;
      }
      const currentPlugin = nextPlugins.find((item) => String(item.id) === String(activePluginId.value));
      // 刷新插件列表时保留当前选中项，避免被重置成列表第一项（其 fromType 可能是群聊）
      const initialPlugin = currentPlugin || nextPlugins[0];
      if (!activePluginId.value || !currentPlugin) {
        activePluginId.value = initialPlugin.id;
        const query = resolveSessionListParams(initialPlugin);
        fromType.value = query.fromType;
        fromId.value = query.fromId;
        if (reset) movePluginToFront(initialPlugin.id);
      } else {
        const query = resolveSessionListParams(initialPlugin);
        fromType.value = query.fromType;
        fromId.value = query.fromId;
      }
      return initialPlugin;
    } catch (e) {
      console.error('获取插件列表失败:', e);
      return null;
    } finally {
      pluginPagination.loading = false;
    }
  };

  return {
    adjustPluginUnreadCount,
    getPluginAvatar,
    getPluginConfig,
    getPluginPhone,
    getPluginPlatform,
    getPluginUnreadTotal,
    isPluginOnline,
    loadPlugins,
    movePluginToFront,
    syncPluginUnreadCount,
  };
}
