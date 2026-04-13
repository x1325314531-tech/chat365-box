'use strict';

const request = require('../utils/request');
const { logger: Log } = require('ee-core/log');
const { validateUrls, validateWalletAddress } = require('../utils/ValidationUrlUtils');

async function getTenantSetting() {
  try {
    return await request.get('/app/tenantSetting');
  } catch (error) {
    const msg = error.message || '';
    const st = error.response && error.response.status;
    const biz = error.response && error.response.data;
    const authFail =
      msg === '登录已过期' ||
      st === 401 ||
      st === 403 ||
      (biz && (biz.code === 401 || biz.code === 403));
    if (authFail) {
      Log.warn('getTenantSetting: 未登录或 token 无效，跳过租户拉取');
      return { code: 401, msg: (biz && biz.msg) || msg || 'token 无效' };
    }
    throw error;
  }
}

async function checkSensitiveContent(content, tenantGlobalConfig) {
  console.log('我是租户配置监控和拦截', tenantGlobalConfig);
  const tenantConfigToTemp = {
    ...JSON.parse(tenantGlobalConfig.triggerSetting || '{}'),
    ...JSON.parse(tenantGlobalConfig.interceptedSetting || '{}')
  };
  const tenantConfig = tenantGlobalConfig || {};
  Log.info('当前租户配置:', tenantConfig);
  Log.info('tenantConfigToTemp', tenantConfigToTemp);

  try {
    Log.info('监控状态', tenantConfig.sensitiveTrigger, tenantConfig.sensitiveTrigger === 'true');
    if (tenantConfig.sensitiveTrigger === 'true') {
      const sensitiveRequestBody = { content };
      Log.info('敏感词检测请求:', sensitiveRequestBody);
      const sensitiveResponse = await request.post('/app/sensitive/check', sensitiveRequestBody);
      Log.info('敏感词检测响应结果:', sensitiveResponse);

      if (sensitiveResponse.code === 200 && sensitiveResponse.data && sensitiveResponse.data.sensitiveWord) {
        try {
          const triggerRequestBody = {
            triggerContent: content,
            triggerType: 0,
            sensitiveWord: sensitiveResponse.data.sensitiveWord
          };
          Log.info('触发验证请求 (Type 0 - 敏感词):', triggerRequestBody);
          await request.post('/app/trigger', triggerRequestBody);
        } catch (triggerError) {
          Log.error('Type 0 触发验证接口失败:', triggerError);
        }

        if (tenantConfig.sensitiveIntercepted === 'true') {
          return {
            success: true,
            data: {
              isSensitive: true,
              reason: `内容包含敏感词: ${sensitiveResponse.data.sensitiveWord}`,
              details: sensitiveResponse.data
            }
          };
        }
      }
    }

    const urlResults = (tenantConfig.urlTrigger === 'true' || tenantConfig.urlIntercepted === 'true') ? validateUrls(content) : [];
    const cryptoResults = (tenantConfig.walletTrigger === 'true' || tenantConfig.walletIntercepted === 'true') ? validateWalletAddress(content) : [];
    Log.info('urlResults', urlResults);
    Log.info('cryptoResults', cryptoResults);

    const hasUrl = urlResults.length > 0;
    const hasCrypto = cryptoResults.length > 0;

    if (hasUrl || hasCrypto) {
      Log.info('本地检测到特殊内容 (URL/Crypto):', { urls: urlResults, crypto: cryptoResults });
      const shouldTrigger = (hasCrypto && tenantConfig.walletTrigger === 'true') || (hasUrl && tenantConfig.urlTrigger === 'true');

      if (shouldTrigger) {
        const triggerType = hasCrypto ? 2 : 1;
        const triggerRequestBody = {
          triggerContent: content,
          triggerType: triggerType.toString()
        };

        Log.info(`触发验证请求 (Type ${triggerType}):`, triggerRequestBody);

        let triggerResponse;
        try {
          triggerResponse = await request.post('/app/trigger', triggerRequestBody);
          Log.info('触发验证响应:', triggerResponse);
        } catch (triggerError) {
          Log.error('触发验证接口调用失败:', triggerError);
          if ((hasCrypto && tenantConfig.walletIntercepted === 'true') || (hasUrl && tenantConfig.urlIntercepted === 'true')) {
            return {
              success: true,
              data: {
                isSensitive: true,
                reason: '安全验证服务暂时不可用，内容疑似受限',
                details: { error: triggerError.message }
              }
            };
          }
        }

        if (triggerResponse && (triggerResponse.code === 200 || triggerResponse.success)) {
          if (triggerResponse.data && (triggerResponse.data.block || triggerResponse.data.sensitiveWord)) {
            return {
              success: true,
              data: {
                isSensitive: true,
                reason: triggerResponse.data.msg || (hasCrypto ? '检测到受限钱包地址' : '检测到受限链接'),
                details: triggerResponse.data
              }
            };
          }
        }
      }

      const shouldIntercept = (hasCrypto && tenantConfig.walletIntercepted === 'true') || (hasUrl && tenantConfig.urlIntercepted === 'true');
      if (shouldIntercept) {
        return {
          success: true,
          data: {
            isSensitive: true,
            reason: hasCrypto ? '检测到受限钱包地址' : '检测到受限链接',
            details: { urls: urlResults, crypto: cryptoResults }
          }
        };
      }
    }

    return {
      success: true,
      data: { isSensitive: false }
    };
  } catch (error) {
    Log.error('checkSensitiveContent 异常:', error);
    return { success: false, msg: error.message };
  }
}

module.exports = {
  getTenantSetting,
  checkSensitiveContent,
};
