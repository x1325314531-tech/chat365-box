'use strict';

const request = require('../utils/request');
const { logger: Log } = require('ee-core/log');

async function syncNewFan(data) {
  try {
    Log.info('开始同步新粉丝:', data);
    const response = await request.post('/app/newFans', data);
    Log.info('同步新粉丝响应:', response);
    return response;
  } catch (error) {
    Log.error('syncNewFan 接口请求失败:', error);
    return { success: false, msg: error.message || '网络请求失败' };
  }
}

async function batchAddFans(data) {
  try {
    Log.info('🚀 开始批量同步粉丝数据:', data.appPhone, '数量:', data.fans?.length);
    const response = await request.post('/app/fansStore/batchAddFans', data);
    Log.info('🚀 批量同步粉丝响应:', response);
    return response;
  } catch (error) {
    Log.error('❌ batchAddFans 接口请求失败:', error);
    return { success: false, msg: error.message || '网络请求失败' };
  }
}

async function getHeavyFans(data) {
  try {
    Log.info('🚀 开始获取重粉数据:', data);
    const params = {
      pageSize: data.pageSize || 10000,
      pageNum: data.pageNum || 1,
      addTimeBegin: data.addTimeBegin || '',
      addTimeEnd: data.addTimeEnd || '',
      appPhone: data.appPhone || '',
      fansType: data.fansType || '重粉'
    };
    const queryString = new URLSearchParams({
      pageSize: params.pageSize,
      pageNum: params.pageNum
    }).toString();
    Log.info('🚀 params:', params);
    const response = await request.post(`/app/fansStore/pageRecord?${queryString}`, params);
    Log.info('🚀 获取重粉响应总量:', response.total);
    return response;
  } catch (error) {
    Log.error('❌ getHeavyFans 接口请求失败:', error);
    return { success: false, msg: error.message || '网络请求失败' };
  }
}

module.exports = {
  syncNewFan,
  batchAddFans,
  getHeavyFans,
};
