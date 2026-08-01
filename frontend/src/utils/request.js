import axios from 'axios';
import Notification from '@/utils/notification';
import router from '@/router';
import { ipc } from '@/utils/ipcRenderer';

// 创建一个 axios 实例
const service = axios.create({
    baseURL: import.meta.env.VITE_BASE_API,
    timeout: 30000,
});

/** 防止并发 401 重复提示 / 重复休眠 */
let authExpiredHandling = false;

/**
 * 登录过期：提示、清本地登录态、休眠主进程 viewsMap 全部会话、跳转登录页
 */
function handleLoginExpired() { //后端也有一个notify-auth-expired.js处理登录过期
    if (authExpiredHandling) {
        return;
    }
    authExpiredHandling = true;

    Notification.message({ message: '登录状态已过期，请重新登录', type: 'error' });
    localStorage.removeItem('box-token');
    localStorage.removeItem('userInfo');

    // 休眠 app.viewsMap 中全部会话 WebContentsView
    if (ipc) {
        ipc.invoke('controller.cardCtr.sleepAllSessions', {}).catch((err) => {
            console.error('[auth-expired] 全部休眠失败:', err);
        });
    }

    router.push('/login');

    setTimeout(() => {
        authExpiredHandling = false;
    }, 3000);
}

// 请求拦截器
service.interceptors.request.use(
    (config) => {
        // 在发送请求之前做些什么，比如添加 token
        // const token = localStorage.getItem('token');
        // if (token) {
        //     config.headers['Authorization'] = `Bearer ${token}`; // 将 token 添加到请求头
        // }
        console.info('config', config);
        
        const token = localStorage.getItem('box-token');
        if (token && !config.skipToken) {
            config.headers['box-token'] = token;
        }
        return config;
    },
    (error) => {
        Notification.message({ message: '请求发送失败，请检查网络或重试', type: 'error' });
        console.error('请求错误:', error);
        error.isHandled = true;
        return Promise.reject(error);
    }
);

// 响应拦截器
service.interceptors.response.use(
    (response) => {
        // 对响应数据做点什么
        const res = response.data;
        // 可以根据返回状态码处理逻辑，比如判断是否请求成功
        if (res.code !== 200) {
            // Token 失效
            if (res.code === 401) {
                handleLoginExpired();
                const e = new Error('Auth failed');
                e.isHandled = true;
                return Promise.reject(e);
            }
            const errorMsg = res.msg || '请求失败';
            Notification.message({ message: errorMsg, type: 'error' });
            console.error('请求失败:', errorMsg);
            const error = new Error(errorMsg);
            error.isHandled = true; // 标记已处理，避免外部再次处理
            return Promise.reject(error);
        }
        
        return res;
    },
    (error) => {
        console.log('异常', error, error.response);
        if (error.isHandled) {
            return Promise.reject(error);
        }

        if (error.response) {
            const { status, data } = error.response;
            if (status === 401) {
                handleLoginExpired();
                error.isHandled = true;
                return Promise.reject(error);
            }
            const errorMessage = status === 500
                ? '网络不稳定，请检查网络或代理设置（code:500）'
                : (data?.msg || data?.message || `请求失败，状态码: ${status}`);
            Notification.message({ message: errorMessage, type: 'error',duration: 3500,dedupeKey: 'session-load',dedupeMs: 1000*10 });
        } else {
            if (error.code !== 'ERR_CANCELED') {
                const hint = error.message || error.code || '';
                Notification.message({
                    message: hint
                        ? `网络异常：${hint}`
                        : '网络错误，请检查代理地址或后端是否已启动',
                    type: 'error',
                });
            }
        }
        console.error('响应错误:', error);
        error.isHandled = true;
        return Promise.reject(error);
    }
);
// 导出请求方法
export function get(url, config = {}) {
    return service.get(url, config);
}

export function post(url, data = {}, config = {}) {
    return service.post(url, data, config);
}

export function put(url, data = {}) {
    return service.put(url, data);
}

export function del(url, params = {}) {
    return service.delete(url, { params });
}

export default service;
