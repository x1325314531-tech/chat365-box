'use strict';

const { app } = require('electron');
const { logger: Log } = require('ee-core/log');
const request = require('../utils/request');

const USER_PROFILE_TABLE = 'user_profile';

/**
 * 用户画像控制器。
 * IPC：controller.userProfileCtr.*
 */
class UserProfileCtrController {
  constructor(ctx) {
    this.ctx = ctx;
  }

  async getFbUserPersonaSummariesByAppIds(args = {}) {
    const appIds = Array.isArray(args.appIds)
      ? args.appIds.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    if (!appIds.length) {
      return { success: true, data: [] };
    }
    const data = [];
    try {
      for (const appId of appIds) {
        const row = await app.sdb.selectOne(USER_PROFILE_TABLE, { app_id: appId });
        const nick = String(row?.nick_name || '').trim();
        if (nick) {
          data.push({ appId, nickName: nick });
        }
      }
      return { success: true, data };
    } catch (err) {
      Log.error('[userProfileCtr.getFbUserPersonaSummariesByAppIds]', err);
      return { success: false, data: [], msg: err?.message || String(err) };
    }
  }

  async upsertFbUserPersonaNickName(args = {}) {
    const appId = String(args.appId || args.app_id || '').trim();
    const nickName = String(args.nickName || args.nickname || args.nick_name || '').trim();
    if (!appId) {
      return { success: false, msg: 'appId missing' };
    }
    if (!nickName) {
      return { success: false, msg: 'nickName missing' };
    }
    const now = Date.now();
    const platform = String(args.platform || '').trim();
    const userId = args.userId != null && String(args.userId).trim() !== '' ? String(args.userId).trim() : '';
    try {
      const row = await app.sdb.selectOne(USER_PROFILE_TABLE, { app_id: appId });
      const patch = { nick_name: nickName, opt_time: now, sync_time: now };
      if (platform) patch.platform = platform;
      if (row) {
        await app.sdb.update(USER_PROFILE_TABLE, patch, { app_id: appId });
        return { success: true, mode: 'update' };
      }
      await app.sdb.insert(USER_PROFILE_TABLE, {
        app_id: appId,
        nick_name: nickName,
        platform: platform || '',
        profile_data: '{}',
        user_id: userId,
        chat_id: appId,
        opt_time: now,
        sync_time: now,
      });
      return { success: true, mode: 'insert' };
    } catch (err) {
      Log.error('[userProfileCtr.upsertFbUserPersonaNickName]', err);
      return { success: false, msg: err?.message || String(err) };
    }
  }

  /** 将远端 getByAppId / 保存接口返回的完整画像写入本地 user_profile */
  async upsertUserProfile(args = {}) {
    const platform = String(args.platform || args.appSource || '').trim();
    const profile = args.profile && typeof args.profile === 'object' && !Array.isArray(args.profile)? args.profile: null;
    const appId = String( args.appId || args.app_id || profile?.appId || '',).trim();
    if (!appId) {
      return { success: false, msg: 'appId missing' };
    }
    if (!platform) {
      return { success: false, msg: 'platform missing' };
    } 
    const nickName = String(
      profile?.nickName || profile?.nickname || profile?.nick_name || args.nickName || '',
    ).trim();
    const now = Date.now();
    const userId =
      args.userId != null && String(args.userId).trim() !== ''
        ? String(args.userId).trim()
        : '';
    const profilePayload = profile || {
      appId,
      nickName,
      platform,
    };
    const rowPayload = {
      app_id: appId, 
      platform,
      nick_name: nickName,
      profile_data: JSON.stringify(profilePayload),
      user_id: userId,
      chat_id: String(profile?.appId || appId).trim() || appId,
      opt_time: now,
      sync_time: now,
    };
    try {
      const row = await app.sdb.selectOne(USER_PROFILE_TABLE, { app_id: appId });
      if (row) {
        await app.sdb.update(USER_PROFILE_TABLE, rowPayload, { app_id: appId });
        return { success: true, mode: 'update' };
      }
      await app.sdb.insert(USER_PROFILE_TABLE, rowPayload);
      return { success: true, mode: 'insert' };
    } catch (err) {
      Log.error('[userProfileCtr.upsertUserProfile]', err);
      return { success: false, msg: err?.message || String(err) };
    }
  }

  /** 主进程拉取 /app/profiles/getByAppId 并 upsert 到本地（供 WebView 等调用） */
  async fetchAndUpsertUserProfile(args = {}) {
    const appId = String(args.appId || args.app_id || '').trim();
    const platform = String(args.platform || args.appSource || 'WhatsApp').trim() || 'WhatsApp';
    if (!appId) {
      return { success: false, msg: 'appId missing' };
    }
    try {
      const res = await request.post('/app/profiles/getByAppId', { appId });
      if (!res || res.code !== 200 || !res.data) {
        return {
          success: false,
          msg: res?.msg || res?.message || 'getByAppId 未返回成功',
        };
      }
      return this.upsertUserProfile({
        appId,
        platform,
        profile: res.data,
        userId: args.userId,
      });
    } catch (err) {
      Log.error('[userProfileCtr.fetchAndUpsertUserProfile]', err);
      return { success: false, msg: err?.message || String(err) };
    }
  }

  async listFbProfilesAndSyncDb(args = {}) {
    const appIds = Array.isArray(args.appIds)
      ? args.appIds.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    if (!appIds.length) {
      return { success: true, data: [] };
    }
    let apiData = [];
    try {
      const platform = String(args.platform || 'FaceBook').trim() || 'FaceBook';
      const res = await request.post('/app/profiles/listProfiles', {
        appIds,
        platform,
      });
      if (res && res.code === 200 && Array.isArray(res.data)) {
        apiData = res.data;
      } else {
        return {
          success: false,
          data: [],
          msg: res?.msg || res?.message || 'listProfiles 未返回成功',
        };
      }
    } catch (err) {
      Log.error('[userProfileCtr.listFbProfilesAndSyncDb] request', err);
      return { success: false, data: [], msg: err?.message || String(err) };
    }

    const now = Date.now();
    const platform = String(args.platform || 'FaceBook').trim() || 'FaceBook';
    const userId = args.userId != null && String(args.userId).trim() !== '' ? String(args.userId).trim() : '';
    const bulkRows = [];
    for (const p of apiData) {
      const appId = String(p.appId || '').trim();
      if (!appId) continue;
      const nickName = String(p.nickName || '').trim();
      bulkRows.push({
        app_id: appId,
        nick_name: nickName,
        platform,
        profile_data: JSON.stringify(p),
        user_id: userId,
        chat_id: appId,
        opt_time: now,
        sync_time: now,
      });
    }
    if (bulkRows.length) {
      try {
        await app.sdb.bulkReplace(USER_PROFILE_TABLE, bulkRows);
      } catch (err) {
        Log.error('[userProfileCtr.listFbProfilesAndSyncDb] bulkReplace', err);
        return { success: false, data: apiData, msg: err?.message || String(err) };
      }
    }
    return { success: true, data: apiData };
  }
}

UserProfileCtrController.toString = () => '[class UserProfileCtrController]';
module.exports = UserProfileCtrController;
