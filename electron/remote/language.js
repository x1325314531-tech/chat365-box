'use strict';

const request = require('../utils/request');
const { logger: Log } = require('ee-core/log');

async function getLanguages() {
  try {
    return await request.get('/app/languageList/languageList');
  } catch (error) {
    throw error;
  }
}

async function getDictData(dictType) {
  try {
    return await request.get(`/app/dict/listData?dictType=${dictType}`);
  } catch (error) {
    Log.error('获取字典数据异常:', error);
    return { code: 500, msg: error.message || '网络请求失败' };
  }
}

module.exports = {
  getLanguages,
  getDictData,
};
