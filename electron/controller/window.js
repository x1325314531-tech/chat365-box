'use strict';

const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { app, BrowserWindow, WebContentsView, dialog, Menu, nativeImage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { getWindowService } = require('../lib/runtime');
const ReferenceDataCtrController = require('./referenceDataCtr');
const { showCustomDialog: runCustomDialog, showDialogTip: runDialogTip } = require('./window-support/custom-dialog-ui');
const { readFrontendSelectionFromDom, setFrontendSelectionByDom } = require('../service/window-support/frontend-selection');
const {
    setUserSessionIntent,
    clearUserSessionIntent,
    getUserSessionIntent,
} = require('../service/window-support/user-session-intent');
const {
  loadingWave_onSessionViewDisplayAllowedChanged,
} = require('../service/window-support/ui-overlay-loading-wave');
class WindowController extends Controller {
    constructor(ctx) {
        super(ctx);
    }

    async addSession(args, event) {
        Log.info('添加回话',args)
        
        const { cardId, platform } = args;

        if (cardId === undefined || cardId === '' || platform === '' || platform === undefined) {
            return { status: false, message: '参数不能为空' };
        }

        try {
            return await getWindowService().addCard(args);
        } catch (error) {
            Log.error('添加会话时出错:', error);
            return { status: false, message: '添加会话时出现异常，请稍后重试' };
        }
    }

    async updateCardPlatformUrl(args, event) {
        const { cardId, platform, platformUrl } = args || {};
        if (!cardId || !platform) {
            return { status: false, message: '参数不能为空' };
        }
        try {
            return await getWindowService().updateCardPlatformUrl(args);
        } catch (error) {
            Log.error('更新会话网址时出错:', error);
            return { status: false, message: '更新网址时出现异常，请稍后重试' };
        }
    }

    async refreshSession(args, event) {
        const { platform, cardId } = args;

        if (cardId === undefined || cardId === '' || platform === '' || platform === undefined) {
            return { status: false, message: '参数不能为空' };
        }

        try {
            return await getWindowService().refreshCard(args);
        } catch (error) {
            Log.error('刷新会话时出错:', error);
            return { status: false, message: '刷新会话时出现异常，请稍后重试' };
        }
    }

    async deleteSession(args, event) {
        const { platform, cardId } = args;

        if (cardId === undefined || cardId === '' || platform === '' || platform === undefined) {
            return { status: false, message: '参数不能为空' };
        }
        try {
            return await getWindowService().deleteCard(args);
        } catch (error) {
            Log.error('删除会话时出错:', error);
            return { status: false, message: '删除会话时出现异常，请稍后重试' };
        }
    }

    async selectSession(args, event) {
        const { cardId, platform } = args;

        if (cardId === undefined || cardId === '' || platform === '' || platform === undefined) {
            return { status: false, message: '参数不能为空' };
        }

        try {
            return await getWindowService().selectCard(args);
        } catch (error) {
            Log.error('选择会话时出错#:', error);
            return { status: false, message: '选择会话时出现异常，请稍后重试' };
        }
    }

    async initSession(args, event) {
        const { cardId, platform } = args;
        if (cardId === undefined || cardId === '' || platform === '' || platform === undefined) {
            return { status: false, message: '参数不能为空' };
        }
        try {
            return await getWindowService().initCard(args);
        } catch (error) {
            Log.error('选择会话时出错:', error);
            return { status: false, message: `启动会话出错${error.message}` };
        }
    }

    async openSessionWithUrl(args, event) {
        const { cardId, platform, url } = args;
        if (cardId === undefined || cardId === '' || platform === '' || platform === undefined || !url) {
            return { status: false, message: '参数不能为空' };
        }
        try {
            return await getWindowService().openSessionWithUrl(args);
        } catch (error) {
            Log.error('按 URL 打开会话时出错:', error);
            return { status: false, message: `按 URL 打开会话出错${error.message}` };
        }
    }

    async getSessions(args, event) {
        const { platform } = args;

        if (platform === undefined || platform === '') {
            return { status: false, message: '参数不能为空', data: [] };
        }

        try {
            const result = await getWindowService().getCards(args);
            return { status: true, message: '查询成功', data: result };
        } catch (error) {
            Log.error('获取会话信息时出错:', error);
            return { status: false, message: '获取会话信息时出现异常，请稍后重试', data: [] };
        }
    }

    async saveSessionOrder(args, event) {   
        const { platform, cardIds } = args;
        if (platform === undefined || platform === '') {
            return { status: false, message: '参数不能为空' };
        }
        try {
            return await getWindowService().saveCardsOrder(args);
        } catch (error) {
            Log.error('保存会话排序时出错:', error);
            return { status: false, message: '保存会话排序时出现异常，请稍后重试' };
        }
    }

    async addConfigInfo(args, event) {
        const { card_id } = args;

        if (card_id === undefined || card_id === '') {
            return { status: false, message: '参数不能为空' };
        }

        try {
            return await getWindowService().saveCardConfig(args);
        } catch (error) {
            Log.error('添加配置信息时出错:', error);
            return { status: false, message: '保存配置时出现异常，请稍后重试' };
        }
    }

    async getConfigInfo(args, event) {
        const { cardId } = args;
        if (cardId === undefined || cardId === '') {
            return {status:false,message:'参数不能为空'}
        }
        try{
            const result = await getWindowService().getCardConfig(args)
            return {status:true,message:'查询成功', data:result}
        }catch(err){
            return {status:false,message:`查询发生错误:${err.message}`};
        }
    }

    async detectFingerprint(args, event) {
        Log.info('[Controller] detectFingerprint received:', args);
        const { cardId } = args;
        if (cardId === undefined || cardId === '') {
            return { status: false, message: '参数不能为空' };
        }
        try {
            return await getWindowService().detectFingerprint(args);
        } catch (error) {
            Log.error('检测指纹时出错:', error);
            return { status: false, message: '检测指纹时出现异常' };
        }
    }
    /* 即将废弃！！！！后期统一改调用：controller.referenceDataCtr.   by 202606 */
    async getDictData(args, event) {
        const dictType = typeof args === 'string' ? args : args?.dictType;
        const force = typeof args === 'object' && args != null ? !!args.force : false;
        if (!dictType) {
            return { code: 400, msg: 'dictType is required', data: [] };
        }
        try {
            const ctr = new ReferenceDataCtrController();
            return await ctr.getDictList({ dictType, force });
        } catch (error) {
            Log.error('getDictData error:', error);
            return { code: 500, msg: 'get dict data failed', data: [] };
        }
    }

    async getSessionConfig(args, event) {
        try {
            return await getWindowService().getSessionConfig(args);
        } catch (error) {
            Log.error('getSessionConfig error:', error);
            return null;
        }
    }

    async saveSessionConfig(args, event) {
        try {
            return await getWindowService().saveSessionConfig(args);
        } catch (error) {
            Log.error('saveSessionConfig error:', error);
            return { status: false, message: 'save session config failed' };
        }
    }

    async getChatHistory(args, event) {
        try {
            const data = await getWindowService().getChatHistory(args);
            return { status: true, data };
        } catch (error) {
            Log.error('getChatHistory error:', error);
            return { status: false, data: [] };
        }
    }

    async sendToWv(args, event) {
        try {
            return await getWindowService().sendToWv(args);
        } catch (error) {
            Log.error('sendToWv error:', error);
            return { status: false, message: 'send to webview failed' };
        }
    }

    async sendToWebViewAndRunJS(args, event) {
        try {
            return await getWindowService().sendToWebViewAndRunJS(args);
        } catch (error) {
            Log.error('executeJavaScript error:', error);
            return { status: false, message: error.message || 'executeJavaScript failed' };
        }
    }

    async getIPInfo(args, event) {
        try {
            return await getWindowService().getIPInfo(args);
        } catch (error) {
            Log.error('获取IP信息出错:', error);
            return { status: false, message: '获取IP信息失败' };
        }
    }

    async getBluetoothInfo(args, event) {
        try {
            return await getWindowService().getBluetoothInfo(args, event);
        } catch (error) {
            Log.error('获取蓝牙信息出错:', error);
            return { status: false, message: '获取蓝牙信息失败' };
        }
    }
    
    async runFetchIpGeoByService(args, event) {
        try {
            return await getWindowService().runFetchIpGeoByService(args);
        } catch (error) {
            Log.error('runFetchIpGeoByService:', error);
            return {
                status: false,
                message: error.message || String(error),
                elapsedSec: '0.0',
                elapsedMs: 0,
            };
        }
    }
    async hideWindow(args, event) {
        try {
            return await getWindowService().hideAllWindow(args);
        } catch (error) {
            return {status:false,message:'隐藏所有窗口发生错误'}
        }
    }

    async setUserSessionIntent(args, event) {
        const intent = setUserSessionIntent(app, args);
        return { status: !!intent, data: intent };
    }

    async clearUserSessionIntent(args, event) {
        clearUserSessionIntent(app, args?.reason || '');
        return { status: true };
    }

    async getUserSessionIntent(args, event) {
        return { status: true, data: getUserSessionIntent(app) };
    }

    async setSessionViewDisplayAllowed(args, event) {
        // 2026041315: 会话视图显示许可开关（修复“切到 Home 时会话 WebView 反向盖住页面”的竞态问题）
        // allowed=false 时立即隐藏所有会话视图；allowed=true 时仅恢复“可显示”状态，由后续业务按需展示。
        const allowed = args?.allowed !== false;
        app.allowSessionViewDisplay = allowed;
        loadingWave_onSessionViewDisplayAllowedChanged(allowed);
        if (!allowed) {
            clearUserSessionIntent(app, 'setSessionViewDisplayAllowed(false)');
            app.viewsMap.forEach((view) => {
                if (view && !view.webContents.isDestroyed()) {
                    view.setVisible(false);
                }
            });
        }
        return { status: true, allowed };
    }

    async getFrontendSelection(args, event) {
        try {
            const data = await readFrontendSelectionFromDom();
            return { status: true, data };
        } catch (error) {
            Log.error('读取前端选中位置失败:', error);
            return { status: false, message: error?.message || '读取失败', data: { platform: '', cardId: '' } };
        }
    }

    async setFrontendSelection(args, event) {
        try {
            const { platform, cardId } = args || {};
            const result = await setFrontendSelectionByDom({ platform, cardId });
            return {
                status: !!result.ok,
                message: result.message || '',
                data: { platform: result.platform, cardId: result.cardId },
            };
        } catch (error) {
            Log.error('设置前端选中位置失败:', error);
            return {
                status: false,
                message: error?.message || '设置失败',
                data: { platform: '', cardId: '' },
            };
        }
    }

    async showConfirmDialog(args, event) {
        const { title, message, type = 'question' } = args;
        const win = BrowserWindow.getFocusedWindow();
        const result = await dialog.showMessageBox(win, {
            type: type,
            title: title || '提示',
            message: message || '',
            buttons: ['确定', '取消'],
            defaultId: 0,
            cancelId: 1
        });
        return { status: true, data: result.response === 0 };
    }
    async logout(args, event) {
        try{
            await getWindowService().logOut();
            return {status:true,message:'退出成功'}
        }catch (error) {
            return {status:false,message:'发生错误'}
        }
    }

    async changeSidebarWidth(args, event) {
        const { isShrunk } = args;
        try {
            return await getWindowService().changeSidebarWidth(isShrunk);
        } catch (error) {
            Log.error('更改侧边栏宽度时出错:', error);
            return { status: false, message: '同步侧边栏状态失败' };
        }
    }

    async changeSidebarLayout(args, event) {
        const { isPlacedTop } = args;
        try {
            return await getWindowService().changeSidebarLayout(isPlacedTop);
        } catch (error) {
            Log.error('更改侧边栏布局时出错:', error);
            return { status: false, message: '同步侧边栏布局失败' };
        }
    }

    async getSidebarState(args, event) {
        try {
            return await getWindowService().getSidebarState();
        } catch (error) {
            Log.error('获取侧边栏状态失败:', error);
            return { isShrunk: false, isPlacedTop: false };
        }
    }

    async setRightOverlayWidth(args, event) {
        const { width } = args || {};
        try {
            return await getWindowService().setRightOverlayWidth(width);
        } catch (error) {
            Log.error('设置右侧覆盖层宽度失败:', error);
            return { status: false, message: 'set right overlay width failed' };
        }
    }

    async setTopOverlayHeight(args, event) {
        const { height } = args || {};
        try {
            return await getWindowService().setTopOverlayHeight(height);
        } catch (error) {
            Log.error('设置顶部覆盖层高度失败:', error);
            return { status: false, message: 'set top overlay height failed' };
        }
    }

    async getRunningSessionsCount(args, event) {
        try {
            return await getWindowService().getRunningSessionsCount();
        } catch (error) {
            return 0;
        }
    }

    async restoreActiveViews(args, event) {
        try {
            return await getWindowService().restoreActiveViews();
        } catch (error) {
            return { status: false };
        }
    }

    async filterNumber(args, event) {
        // 解构参数
        const { platform, cardId, phoneNumber } = args;
        // 检查参数是否为空或不符合要求
        if (!this._isValidString(platform) || !this._isValidString(cardId) ||!this._isValidString(phoneNumber)) {
            return {status:false,message:'传入参数有误'}
        }
        try {
            // 参数验证通过，继续执行过滤逻辑
            return await getWindowService().filterNumber(args);
        } catch (error) {
            Log.error("过滤过程中出错:", error);
            return {status:false,message:error.message};
        }
    }

    async getPhoneNumberList(args, event) {
        // 解构参数
        const { platform, cardId } = args;
        // 检查参数是否为空或不符合要求
        if (!this._isValidString(platform) || !this._isValidString(cardId)) {
            return {status:false,message:'传入参数有误'}
        }
        return await getWindowService().getPhoneNumberList(args);
    }
    async deletePhoneNumber(args, event) {
        // 解构参数
        const {platform, phoneNumber } = args;
        // 检查参数是否为空或不符合要求
        if (!this._isValidString(phoneNumber) || !this._isValidString(platform)) {
            return {status:false,message:'传入参数有误'}
        }
        return await getWindowService().deletePhoneNumber(args);
    }

    async sendMessage(args, event) {
        // 解构参数
        const { platform, cardId, phoneNumber } = args;
        // 检查参数是否为空或不符合要求
        if (!this._isValidString(platform) || !this._isValidString(cardId) ||!this._isValidString(phoneNumber)) {
            return {status:false,message:'传入参数有误'}
        }
        try {
            // 参数验证通过，继续执行过滤逻辑
            return await getWindowService().sendMessage(args);
        } catch (error) {
            Log.error("发送消息出错:", error);
            return {status:false,message:error.message};
        }
    }

    async handleMinimize(args, event) {
        return await getWindowService().handleMinimize();
    }

    async handleMaximize(args, event) {
        return await getWindowService().handleMaximize();
    }

    async handleClose(args, event) {
        return await getWindowService().handleClose();
    }

    async getWindowStatus(args, event) {
        return await getWindowService().getWindowStatus();
    }

    async showContextMenu(args, event) {
        const { items } = args; // items: [{ label, action, icon, type? }]
        try {
            const win = BrowserWindow.getFocusedWindow();
            if (!win) return { status: false, action: null };
            
            return await new Promise((resolve) => {
                const template = items.map(item => {
                    if (item.type === 'separator') return { type: 'separator' };
                    
                    const menuItem = {
                        label: item.label,
                        click: () => resolve({ status: true, action: item.action })
                    };

                    if (item.icon) {
                        try {
                            if (item.icon.startsWith('data:image')) {
                                menuItem.icon = nativeImage.createFromDataURL(item.icon).resize({ width: 16, height: 16 });
                            } else {
                                let processedPath = item.icon;
                                
                                // 处理 @fs 前缀（Electron 常用）
                                if (processedPath.startsWith('/@fs/')) {
                                    processedPath = processedPath.slice(5);
                                }
                                
                                // 移除 URL 参数
                                if (processedPath.includes('?')) {
                                    processedPath = processedPath.split('?')[0];
                                }

                                // 统一驱动器号格式 (Windows)
                                if (process.platform === 'win32' && processedPath.startsWith('/') && processedPath[2] === ':') {
                                    processedPath = processedPath.slice(1);
                                }

                                // 逐层尝试路径
                                let iconPath = '';
                                const possiblePaths = [
                                    path.isAbsolute(processedPath) ? processedPath : null,
                                    path.join(app.getAppPath(), processedPath),
                                    path.join(app.getAppPath(), 'public', 'dist', processedPath.startsWith('/') ? processedPath.slice(1) : processedPath),
                                    path.join(app.getAppPath(), 'frontend', processedPath),
                                    path.join(app.getAppPath(), 'public', 'images', path.basename(processedPath))
                                ].filter(p => p !== null);

                                for (const p of possiblePaths) {
                                    if (fs.existsSync(p)) {
                                        iconPath = p;
                                        break;
                                    }
                                }

                                if (iconPath && fs.existsSync(iconPath)) {
                                    menuItem.icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
                                } else {
                                    // 兜底方案：如果是 Base64 但未带前缀，或者其他情况
                                    try {
                                        menuItem.icon = nativeImage.createFromDataURL(item.icon).resize({ width: 16, height: 16 });
                                    } catch (e) {
                                        // 忽略
                                    }
                                }
                            }
                        } catch (e) {
                            Log.error('加载菜单图标失败:', e);
                        }
                    }

                    return menuItem;
                });
                const menu = Menu.buildFromTemplate(template);
                menu.popup({
                    window: win,
                    callback: () => resolve({ status: false, action: null })
                });
            });
        } catch (error) {
            Log.error('showContextMenu error:', error);
            return { status: false, action: null };
        }
    }
    async showCustomDialog(args = {}, event) {
        return runCustomDialog(args, { BrowserWindow, Log, screen });
    }
    async showDialogTip(args = {}, event) {
        return await getWindowService().showDialogTip(args);
    }
    _isValidString(input) {
        return typeof input === 'string' && input.trim() !== '';
    }
}

WindowController.toString = () => '[class WindowController]';
module.exports = WindowController;
