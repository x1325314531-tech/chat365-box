'use strict';

const request = require('../utils/request');
const { logger: Log } = require('ee-core/log');

async function agentChat(params) {
  try {
    Log.info('🚀 调用 AI 润色接口:', params);
    const response = await request.post('/app/agentChat', params);
    Log.info('AI 润色响应结果：', response);
    if (response.code === 200) {
      return { success: true, data: response.data };
    }
    return { success: false, msg: response.msg || 'AI 润色失败' };
  } catch (error) {
    Log.error('❌ agentChat 接口请求失败:', error);
    return { success: false, msg: error.message || '网络请求失败' };
  }
}

async function agentChatTranslate(params) {
  try {
    Log.info('🚀 调用 AI 翻译接口:', params);
    const response = await request.post('/app/agentChat/translate', params);
    Log.info('AI 翻译响应结果：', response);
    if (response.code === 200) {
      return { success: true, data: response.data };
    }
    return { success: false, msg: response.msg || 'AI 翻译失败' };
  } catch (error) {
    Log.error('❌ agentChatTranslate 接口请求失败:', error);
    return { success: false, msg: error.message || '网络请求失败' };
  }
}

module.exports = {
  agentChat,
  agentChatTranslate,
};
