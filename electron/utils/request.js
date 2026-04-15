// request.js — 主进程 HTTP（baseURL 来自 electron 配置 apiBaseUrl，与前端环境一致）
const axios = require('axios');
const { app } = require('electron');
const { logger: Log } = require('ee-core/log');
const { getApiBaseUrl } = require('../lib/api-config');
const { clearMainTokenAndNotifyRenderer } = require('../lib/notify-auth-expired');

const axiosInstance = axios.create({
    timeout: 15000,
    headers: {
        'Content-Type': 'application/json',
    },
});

// 请求拦截器
axiosInstance.interceptors.request.use(
    (config) => {
        config.baseURL = getApiBaseUrl();
        // 自动注入 Token
        if (app.boxToken) {
            config.headers['box-token'] = app.boxToken;
        }

        // 增强日志：打印完整地址和 Token 状态，方便排查环境或鉴权问题
        Log.info(`[Main Request] ${config.method.toUpperCase()} ${config.baseURL}${config.url} (Token: ${app.boxToken ? 'OK' : 'MISSING'})`);
        
        return config;
    },
    (error) => {
        return Promise.reject(error);
    }
);

// 响应拦截器
axiosInstance.interceptors.response.use(
    (response) => {
        const requestUrl = axios.getUri(response.config);
        if (response.data && (response.data.code === 401 || response.data.code === 403)) {
            Log.warn('Token 过期或无效，需要重新登录', requestUrl);
            clearMainTokenAndNotifyRenderer();
            return Promise.reject(new Error('登录已过期'));
        }
        Log.info('响应 URL', requestUrl);
        Log.info('响应数据', response.data);
        return response.data;
    },
    (error) => {
        if (error.config) {
            Log.warn('请求失败 URL', axios.getUri(error.config));
        }
        // HTTP 状态码为 401 的情况
        if (error.response && (error.response.status === 401 || error.response.status === 403)) {
            Log.warn('HTTP 401 未授权');
            clearMainTokenAndNotifyRenderer();
        }
        
        return Promise.reject(error);
    }
);

// 导出请求方法
module.exports = {
    get: (url, config) => axiosInstance.get(url, config),
    post: (url, data, config) => axiosInstance.post(url, data, config),
    put: (url, data, config) => axiosInstance.put(url, data, config),
    delete: (url, config) => axiosInstance.delete(url, config),
    axiosInstance // 如果需要自定义使用实例
};
