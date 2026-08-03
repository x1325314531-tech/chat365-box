'use strict';

const path = require('path');
const fs = require('fs');
const FormData = require('form-data');
const request = require('../utils/request');
const { logger: Log } = require('ee-core/log');

async function translateText(text, localLanguage, targetLanguage, platform) {
  const requestBody = {
    fromLang: localLanguage,
    targetLang: targetLanguage,
    text,
  };
  if (platform) requestBody.platform = platform;

  Log.info('requestBody', requestBody);
  try {
    const response = await request.post('/app/translate', requestBody);
    Log.info('文本翻译应结果：', response);

    if (response.code === 200) {
      return { success: true, data: response.data };
    }
    return { success: false, msg: response.msg || '翻译服务异常' };
  } catch (error) {
    Log.error('translateText 接口请求失败:', error);
    return { success: false, msg: '网络请求失败，请检查网络连接' };
  }
}

async function translateImage(filePath, fromLang, targetLang) {
  try {
    if (!fs.existsSync(filePath)) {
      throw new Error('文件不存在');
    }

    const formData = new FormData();
    const fileName = path.basename(filePath);
    formData.append('file', fs.createReadStream(filePath), {
      filename: fileName,
      contentType: 'image/png'
    });

    Log.info('开始图片翻译:', { filePath, from: fromLang, target: targetLang });

    const url = `/app/mediaTranslate/image?from=${fromLang}&target=${targetLang}`;
    const config = {
      headers: {
        ...formData.getHeaders()
      }
    };
    Log.info('图片请求参数', { url, fileName, headers: config.headers });

    const response = await request.post(url, formData, config);
    Log.info('图片翻译响应:', response);

    if (response.code === 200) {
      let finalData = response.data;

      if (finalData && typeof finalData === 'object' && finalData.error_code === '0') {
        finalData = finalData.data || finalData;
      } else if (finalData && typeof finalData === 'object' && (finalData.error_code || (finalData.code && finalData.code !== 200))) {
        Log.error('图片翻译服务内部错误:', finalData);
        return {
          success: false,
          msg: finalData.error_msg || finalData.msg || `翻译接口内部错误(${finalData.error_code || finalData.code})`
        };
      }

      try {
        if (typeof finalData === 'string' && (finalData.startsWith('{') || finalData.startsWith('['))) {
          const parsedData = JSON.parse(finalData);
          if (parsedData.error_code === '0') {
            finalData = parsedData.data || parsedData;
          } else if (parsedData.error_code || (parsedData.code && parsedData.code !== 200)) {
            Log.error('图片翻译服务内部错误:', parsedData);
            return {
              success: false,
              msg: parsedData.error_msg || parsedData.msg || `翻译接口内部错误(${parsedData.error_code || parsedData.code})`
            };
          } else {
            finalData = parsedData;
          }
        }
      } catch (error) {
        Log.warn('尝试解析响应数据失败，按原样返回:', error.message);
      }

      Log.info('图片翻译结果响应:', finalData);
      return { success: true, data: finalData };
    }

    return { success: false, msg: response.msg || '图片翻译请求失败' };
  } catch (error) {
    Log.error('图片翻译异常:', error);
    return { success: false, msg: error.message || '图片翻译通信异常' };
  }
}

async function translateVoice(filePath, fromLang, targetLang, format, rate) {
  try {
    if (!fs.existsSync(filePath)) {
      throw new Error('语音文件不存在');
    }

    const formData = new FormData();
    const fileName = path.basename(filePath);
    formData.append('file', fs.createReadStream(filePath), {
      filename: fileName,
      contentType: `audio/${format}`
    });
    if(fromLang="auto" ){
      fromLang="en";
    }
    Log.info('开始语音翻译:', { filePath, from: fromLang, target: targetLang, format, rate });

    let url = `/app/mediaTranslate/voice?from=${fromLang}&target=${targetLang}&format=${format}`;
    if (rate) {
      url += `&rate=${rate}`;
    }

    const config = {
      headers: {
        ...formData.getHeaders()
      }
    };
    Log.info('语音请求参数', { url, fileName, headers: config.headers });

    const response = await request.post(url, formData, config);
    Log.info('语音翻译原始响应:', JSON.stringify(response));

    if (response && response.code === 200) {
      let finalData = response.data;

      if (finalData && typeof finalData === 'object' && finalData.error_code === '0') {
        finalData = finalData.data || finalData;
      } else if (finalData && typeof finalData === 'object' && (finalData.error_code || (finalData.code && finalData.code !== 200))) {
        Log.error('语音翻译服务内部错误:', finalData);
        return {
          success: false,
          msg: finalData.error_msg || finalData.msg || `翻译接口内部错误(${finalData.error_code || finalData.code})`
        };
      }

      try {
        if (typeof finalData === 'string' && (finalData.startsWith('{') || finalData.startsWith('['))) {
          const parsedData = JSON.parse(finalData);
          if (parsedData.error_code === '0') {
            finalData = parsedData.data || parsedData;
          } else if (parsedData.error_code || (parsedData.code && parsedData.code !== 200)) {
            Log.error('语音翻译服务内部错误 (parsed):', parsedData);
            const voiceErrorMap = {
              20200: '语音音频太低或语音文件损坏',
              20201: '音频数据大小超过限制',
              20202: '文件格式不支持',
            };
            const friendlyMsg = voiceErrorMap[parsedData.code] || voiceErrorMap[parsedData.error_code]
              || parsedData.error_msg || parsedData.msg
              || `翻译接口内部错误(${parsedData.error_code || parsedData.code})`;
            return {
              success: false,
              msg: friendlyMsg,
              code: parsedData.code || parsedData.error_code
            };
          } else {
            finalData = parsedData;
          }
        }
      } catch (error) {
        Log.warn('语音响应解析失败:', error.message);
      }

      return { success: true, data: finalData };
    }

    let detailMsg = '';
    if (response.data) {
      if (typeof response.data === 'string') {
        detailMsg = response.data;
      } else if (typeof response.data === 'object') {
        detailMsg = response.data.error_msg || response.data.msg || response.data.message || '';
      }
    }
    const finalMsg = detailMsg || response.msg || '语音翻译请求失败';
    Log.info('语音翻译失败, code:', response.code, 'msg:', finalMsg);
    return { success: false, msg: finalMsg, code: response.code };
  } catch (error) {
    Log.error('语音翻译异常:', error);
    return { success: false, msg: error.message || '语音翻译通信异常' };
  }
}

module.exports = {
  translateText,
  translateImage,
  translateVoice,
};
