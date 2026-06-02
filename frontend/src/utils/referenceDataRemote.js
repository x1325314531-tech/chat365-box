/**
 * 前端访问主进程 referenceData 缓存（language.js / dict.js），不在渲染进程重复缓存。
 */
import { ipc } from '@/utils/ipcRenderer';

const extractLanguageList = (res) => {
  if (res?.code === 200 && Array.isArray(res?.data) && res.data.length) return res.data;
  return null;
};

const mapDictOptions = (res) => {
  if (res?.code !== 200 || !Array.isArray(res?.data)) return null;
  return res.data.map((item) => ({
    label: item.dictLabel,
    value: item.dictValue,
  }));
};

export async function getCachedTranslationLanguageList() {
  const res = await ipc.invoke('controller.referenceDataCtr.getCachedLanguageList');
  return extractLanguageList(res);
}

export async function loadTranslationLanguageList(force = false) {
  const res = await ipc.invoke('controller.referenceDataCtr.getLanguageList', { force: !!force });
  return extractLanguageList(res);
}

export async function getCachedBoxAgentModelOptions() {
  const res = await ipc.invoke('controller.referenceDataCtr.getBoxAgentModelsCached');
  return mapDictOptions(res);
}

export async function loadBoxAgentModelOptions(force = false) {
  const res = await ipc.invoke('controller.referenceDataCtr.getBoxAgentModels', { force: !!force });
  return mapDictOptions(res);
}

export async function getCachedBoxAgentDictOptions(dictType) {
  const res = await ipc.invoke('controller.referenceDataCtr.getCachedDictList', { dictType });
  return mapDictOptions(res);
}

export async function loadBoxAgentDictOptions(dictType, force = false) {
  const res = await ipc.invoke('controller.referenceDataCtr.getDictList', { dictType, force: !!force });
  return mapDictOptions(res);
}

export const getCachedBoxAgentToneOptions = () => getCachedBoxAgentDictOptions('box_agent_tone');
export const loadBoxAgentToneOptions = (force) => loadBoxAgentDictOptions('box_agent_tone', force);
export const getCachedBoxAgentThemeOptions = () => getCachedBoxAgentDictOptions('box_agent_theme');
export const loadBoxAgentThemeOptions = (force) => loadBoxAgentDictOptions('box_agent_theme', force);
export const getCachedBoxAgentRoleOptions = () => getCachedBoxAgentDictOptions('box_agent_role');
export const loadBoxAgentRoleOptions = (force) => loadBoxAgentDictOptions('box_agent_role', force);

/** 打开页面前从主进程缓存快速回填下拉选项 */
export async function hydrateReferenceDataFromMainCache() {
  const [langs, models, tone, theme, role] = await Promise.all([
    getCachedTranslationLanguageList(),
    getCachedBoxAgentModelOptions(),
    getCachedBoxAgentToneOptions(),
    getCachedBoxAgentThemeOptions(),
    getCachedBoxAgentRoleOptions(),
  ]);
  return { langs, models, tone, theme, role };
}
