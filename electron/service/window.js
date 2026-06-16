'use strict';

const { logger: Log } = require('ee-core/log');
const axios = require('axios');
const { app, session, BrowserWindow, screen } = require('electron');
const { exec } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);
const { getConfigJsonStorage } = require('../lib/config-json-storage');
const { Service } = require('../lib/framework');
const { showDialogTip: runDialogTip } = require('../controller/window-support/custom-dialog-ui');
const { resolveMainWindow } = require('../lib/main-window');
const { fetchIpGeo: runFetchIpGeo } = require('../utils/NetGetIpGeoGost');
const { DEFAULT_PLATFORMS, getPlatformUrl } = require('./window-support/platforms');
const {
    getSessionConfig: loadSessionConfig,
    saveSessionConfig: persistSessionConfig,
    getChatHistory: loadChatHistory,
    sendToWv: sendToWebView,
    sendToWebViewAndRunJS: runSendToWebViewAndRunJS,
} = require('./window-support/session-bridge');
const {
    filterNumber: runFilterNumber,
    getPhoneNumberList: loadPhoneNumberList,
    deletePhoneNumber: removePhoneNumber,
    sendMessage: runSendMessage,
} = require('./window-support/number-tools');
const {
    addCard: createCard,
    updateCardPlatformUrl: patchCardPlatformUrl,
    refreshCard: reloadCard,
    deleteCard: removeCard,
    selectCard: activateCard,
    initCard: initializeCard,
    openCardWithUrl: openCardByUrl,
} = require('./window-support/card-lifecycle');
const {
    changeSidebarWidth: updateSidebarWidth,
    changeSidebarLayout: updateSidebarLayout,
    getSidebarState: readSidebarState,
    setRightOverlayWidth: updateRightOverlayWidth,
    setTopOverlayHeight: updateTopOverlayHeight,
} = require('./window-support/sidebar-layout');
const {
    hideAllWindow: hideRuntimeWindows,
    logOut: performLogout,
    getRunningSessionsCount: countRunningSessions,
    restoreActiveViews: restoreRuntimeViews,
} = require('./window-support/runtime-sessions');
const {
    getIPInfo: fetchIPInfo,
    getBluetoothInfo: fetchBluetoothInfo,
    runFetchIpGeoByService: fetchIpGeoByService,
} = require('./window-support/device-network');
const {
    resizeView,
    applyProxySettings,
    addListener,
    createWebView,
    generateRandomDesktopUA,
    loadConfig,
    setCookies,
    destroyView,
    openFingerprintDetectWindow,
} = require('./window-support/view-manager');
/**
 * 示例服务（service层为单例）
 * @class
 */
class WindowService extends Service {

    constructor(ctx) {
        super(ctx);
        app.platforms = app.platforms || DEFAULT_PLATFORMS;
        this.isShrunk = false; // 记录侧边栏是否收缩
        this.isPlacedTop = false; // 记录侧边栏是否置顶
        this.rightOverlayWidth = 0;
        this.topOverlayHeight = 0;
    }

    _getLayoutState() {
        return {
            isShrunk: this.isShrunk,
            isPlacedTop: this.isPlacedTop,
            rightOverlayWidth: this.rightOverlayWidth,
            topOverlayHeight: this.topOverlayHeight,
        };
    }

    _setLayoutState(patch = {}) {
        if (Object.prototype.hasOwnProperty.call(patch, 'isShrunk')) {
            this.isShrunk = patch.isShrunk;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'isPlacedTop')) {
            this.isPlacedTop = patch.isPlacedTop;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'rightOverlayWidth')) {
            this.rightOverlayWidth = patch.rightOverlayWidth;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'topOverlayHeight')) {
            this.topOverlayHeight = patch.topOverlayHeight;
        }
    }

    async addCard(args, event) {
        return createCard(args, {
            app,
            getPlatformUrl,
            defaultPlatforms: DEFAULT_PLATFORMS,
            generateRandomDesktopUA: () => this._generateRandomDesktopUA(),
            Log,
        });
    }

    async updateCardPlatformUrl(args, event) {
        return patchCardPlatformUrl(args, { app, Log });
    }

    async refreshCard(args, event) {
        return reloadCard(args, {
            app,
            createWebView: (cardId, platform) => this._createWebView(cardId, platform),
            destroyView: (cardId) => this._destroyView(cardId),
            loadConfig: (cardId) => this._loadConfig(cardId),
            addListener: (view) => this._addListener(view),
            Log,
        });
    }

    async deleteCard(args, event) {
        return removeCard(args, {
            app,
            destroyView: (cardId) => this._destroyView(cardId),
            Log,
        });
    }

    async selectCard(args, event) {
        return activateCard(args, {
            app,
            createWebView: (cardId, platform) => this._createWebView(cardId, platform),
            destroyView: (cardId) => this._destroyView(cardId),
            loadConfig: (cardId) => this._loadConfig(cardId),
            addListener: (view) => this._addListener(view),
            Log,
        });
    }
    //初始化卡片，不显示
    async initCard(args, event) {
        return initializeCard(args, {
            app,
            createWebView: (cardId, platform) => this._createWebView(cardId, platform),
            destroyView: (cardId) => this._destroyView(cardId),
            loadConfig: (cardId) => this._loadConfig(cardId),
            Log,
        });
    }
    async openSessionWithUrl(args, event) {
        return openCardByUrl(args, {
            app,
            createWebView: (cardId, platform) => this._createWebView(cardId, platform),
            destroyView: (cardId) => this._destroyView(cardId),
            loadConfig: (cardId) => this._loadConfig(cardId),
            addListener: (view) => this._addListener(view),
            Log,
        });
    }
    async getCards(args, event) {
        const { platform, accountId } = args;
        const rows = await app.sdb.select('cards', { platform: platform, account_id: accountId });
        return rows.sort((a, b) => {
            const ao = Number(a.sort_order) || 0;
            const bo = Number(b.sort_order) || 0;
            if (ao && bo) return ao - bo;
            if (ao) return -1;
            if (bo) return 1;
            return 0;
        });
    }

    async saveCardsOrder(args, event) {    
        const { platform, accountId, cardIds } = args;
        if (!platform || !Array.isArray(cardIds) || cardIds.length === 0) {
            return { status: false, message: '参数不能为空' };
        }
        try {
            for (let i = 0; i < cardIds.length; i++) {
                const cardId = cardIds[i];
                if (!cardId) continue;
                await app.sdb.update(
                    'cards',
                    { sort_order: i + 1 },
                    { card_id: cardId, platform, account_id: accountId }
                );
            }
            return { status: true, message: '排序已保存' };
        } catch (error) {
            Log.error('保存会话排序时出错:', error);
            return { status: false, message: '保存排序失败' };
        }
    }

    async saveCardConfig(args, event) {
        const { card_id, name } = args;
        const config = await app.sdb.selectOne('card_config', { card_id: card_id });
        
        if (config) {
            // 获取数据库中 card_config 表的实际字段
            const existingColumns = app.sdb.getExistingColumns('card_config') || {};
            
            // 过滤 args，只保留数据库中存在的字段
            const configArgs = {};
            for (const key in args) {
                if (key in existingColumns && key !== 'card_id') {
                    configArgs[key] = args[key];
                }
            }

            // 执行更新
            const count = await app.sdb.update('card_config', configArgs, { card_id: card_id });
            
            // 更新 cards 表中的名称
            if (name !== undefined && name !== '') {
                await app.sdb.update('cards', { card_name: name }, { card_id: card_id });
            }
            
            if (count > 0 || (name !== undefined && name !== '')) {
                return { status: true, message: '保存成功' };
            } else {
                return { status: false, message: '没有数据被修改' };
            }
        }
        return { status: false, message: '找不到对应配置数据' };
    }

    async getCardConfig(args, event) {
        const { cardId } = args;
        // 查找数据库中对应的平台 and cardId 的记录
        const data = await app.sdb.selectOne('card_config',{card_id:cardId})
        if (data) {
            return data;
        }else {
            return {}
        }
    }

    async detectFingerprint(args, event) {
        return openFingerprintDetectWindow(args, { app, Log });
    }

    async getIPInfo(args, event) {
        return fetchIPInfo({ axios, Log });
    }

    async hideAllWindow() {
        return hideRuntimeWindows({ app });
    }
    async logOut(args, event) {
        return performLogout(args, {
            app,
            session,
            resolveMainWindow,
            destroyView: (cardId) => this._destroyView(cardId),
            Log,
        });
    }

    async changeSidebarWidth(isShrunk) {
        return updateSidebarWidth(isShrunk, {
            app,
            resolveMainWindow,
            getState: () => this._getLayoutState(),
            setState: (patch) => this._setLayoutState(patch),
            resizeView: (mainWin, view) => this._resizeView(mainWin, view),
            Log,
        });
    }

    async changeSidebarLayout(isPlacedTop) {
        return updateSidebarLayout(isPlacedTop, {
            app,
            resolveMainWindow,
            getState: () => this._getLayoutState(),
            setState: (patch) => this._setLayoutState(patch),
            resizeView: (mainWin, view) => this._resizeView(mainWin, view),
            Log,
        });
    }

    async getSidebarState() {
        return readSidebarState({
            getState: () => this._getLayoutState(),
        });
    }

    async getSessionConfig(chatId) {
        return loadSessionConfig(chatId, getConfigJsonStorage);
    }

    async saveSessionConfig(args = {}) {
        return persistSessionConfig(args, getConfigJsonStorage);
    }

    async getChatHistory(args = {}) {
        return loadChatHistory(args, { app, Log });
    }

    async sendToWv(args = {}) {
        return sendToWebView(args, { app, Log });
    }

    async sendToWebViewAndRunJS(args = {}) {
        return runSendToWebViewAndRunJS(args, { app, Log });
    }

    async showDialogTip(args = {}) {
        return runDialogTip(args, { BrowserWindow, Log, screen });
    }

    async setRightOverlayWidth(width = 0) {
        return updateRightOverlayWidth(width, {
            app,
            resolveMainWindow,
            getState: () => this._getLayoutState(),
            setState: (patch) => this._setLayoutState(patch),
            resizeView: (mainWin, view) => this._resizeView(mainWin, view),
            Log,
        });
    }

    async setTopOverlayHeight(height = 0) {
        return updateTopOverlayHeight(height, {
            app,
            resolveMainWindow,
            getState: () => this._getLayoutState(),
            setState: (patch) => this._setLayoutState(patch),
            resizeView: (mainWin, view) => this._resizeView(mainWin, view),
            Log,
        });
    }

    async getRunningSessionsCount(args, event) {
        return countRunningSessions({ app, Log });
    }

    async restoreActiveViews(args, event) {
        return restoreRuntimeViews({
            app,
            initCard: (payload) => this.initCard(payload),
            Log,
        });
    }

    async filterNumber(args, event) {
        return runFilterNumber(args, {
            app,
            getPlatformUrl,
            defaultPlatforms: DEFAULT_PLATFORMS,
        });
    }
    async getPhoneNumberList(args, event) {
        return loadPhoneNumberList(args, { app });
    }
    async deletePhoneNumber(args, event) {
        return removePhoneNumber(args, { app });
    }
    async sendMessage(args, event) {
        return runSendMessage(args, {
            app,
            getPlatformUrl,
            defaultPlatforms: DEFAULT_PLATFORMS,
        });
    }

    async handleMinimize() {
        const mainWin = resolveMainWindow();
        if (mainWin) mainWin.minimize();
    }

    async handleMaximize() {
        const mainWin = resolveMainWindow();
        if (mainWin) {
            if (mainWin.isMaximized()) {
                mainWin.unmaximize();
            } else {
                mainWin.maximize();
            }
        }
    }

    async handleClose() {
        const mainWin = resolveMainWindow();
        if (mainWin) mainWin.close();
    }

    async getWindowStatus() {
        const mainWin = resolveMainWindow();
        return {
            isMaximized: mainWin ? mainWin.isMaximized() : false
        };
    }
    
    _resizeView(mainWin, view) {
        return resizeView(mainWin, view, {
            ...this._getLayoutState(),
        });
    }
    async _applyProxySettings(webContents, config) {
        return applyProxySettings(webContents, config, Log);
    }
    _addListener(view) {
        return addListener(view, {
            app,
            isPackaged: app.isPackaged,
            getLayoutState: () => this._getLayoutState(),
        });
    }
    _createWebView(cardId, platform) {
        return createWebView(cardId, platform);
    }
    _generateRandomDesktopUA() {
        return generateRandomDesktopUA();
    }

    async _loadConfig(cardId) {
        return loadConfig(cardId, {
            app,
            Log,
            getPlatformUrl,
        });
    }

    /**
     * 解析并设置 Cookies
     * 支持两种格式：
     *   1. 标准 Cookie 字符串: "name1=val1; name2=val2"
     *   2. JSON 数组: [{ url, name, value, domain?, path?, secure?, httpOnly? }]
     * @param {Electron.WebContents} webContents
     * @param {string} cookie - cookie 字符串或 JSON 字符串
     * @param {string} [targetUrl] - 目标站点 URL（用于推断 domain）
     */
    async _setCookies(webContents, cookie, targetUrl) {
        return setCookies(webContents, cookie, targetUrl, Log);
    }

    _destroyView(cardId) {
        return destroyView(cardId, { app, Log });
    }

    _getSystemLanguage() {
        // 使用环境变量 `LANG` 来获取系统语言（在 Linux 和 macOS 上适用）
        if (process.env.LANG) {
            return process.env.LANG.split('.')[0]; // `LANG` 格式可能是 `en_US.UTF-8`
        }

        // 使用 `Intl.DateTimeFormat` 获取系统区域设置（适用于跨平台）
        return Intl.DateTimeFormat().resolvedOptions().locale;
    }
    
    async getBluetoothInfo(args, event) {
        return fetchBluetoothInfo({ execPromise, Log });
    }

    async runFetchIpGeoByService(args) {
        return fetchIpGeoByService(args, { runFetchIpGeo });
    }

}

WindowService.toString = () => '[class WindowService]';
module.exports = WindowService;
