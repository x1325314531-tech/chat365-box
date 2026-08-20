'use strict';

const request = require('../utils/request');
const dayjs = require('dayjs');
const { logger: Log, loadLog } = require('ee-core/log');

let aiReplyLog = null;
const getAiReplyLog = () => {
  if (!aiReplyLog) {
    aiReplyLog = loadLog().get('aiReplyLogger');
  }
  return aiReplyLog;
};

const stringifyLogValue = (value) => {
  try {
    return JSON.stringify(value, null, 2);
  } catch (error) {
    return String(value);
  }
};

const writeAiReplyLog = (link, params, result) => {
  try {
    getAiReplyLog().info(
      [
        `------- ${dayjs().format('YYYY-MM-DD HH:mm:ss.SSS')} -------`,
        `链接：${String(link || '-')}`,
        `请求参数：${stringifyLogValue(params)}`,
        `返回值：${stringifyLogValue(result)}`,
      ].join('\n'),
    );
  } catch (error) {
    Log.error('[aiReplayByPost] 写入 AI 评论日志失败:', error);
  }
};

/**
 * 根据帖子或评论上下文生成 AI 回复。
 */
async function aiReplyByPost(params, meta = {}) {
  let result;
  try {
    Log.info('[aiReplayByPost] 调用 AI 评论生成接口');
    const response = await request.post('/app/agentChat/comment', params);
    if (response?.code === 200) {
      result = { success: true, data: response.data };
    } else {
      result = {
        success: false,
        msg: response?.msg || 'AI 评论生成失败',
      };
    }
  } catch (error) {
    Log.error('[aiReplayByPost] AI 评论生成接口请求失败:', error);
    result = {
      success: false,
      msg: error?.message || '网络请求失败',
    };
  }
  writeAiReplyLog(meta.link, params, result);
  return result;
}

module.exports = {
  aiReplyByPost,
};
