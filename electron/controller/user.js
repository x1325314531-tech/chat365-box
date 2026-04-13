'use strict';

const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { getUserService } = require('../lib/runtime');
class UserController extends Controller {
    constructor(ctx) {
        super(ctx);
    }
    //获取用户画像信息（不存在则初始化）
    async getUserPortrait(args,event) {
        const {card_id,platform,phone_number} = args;
        if (!this._isValidString(platform) || !this._isValidString(card_id) ||!this._isValidString(phone_number)) {
            return {status:false,message:"参数有误"};
        }
        return await getUserService().getUserPortrait(args);
    }

    //添加跟进记录
    async addFollowRecord(args,event) {
        const {card_id,platform,phone_number} = args;
        if (!this._isValidString(platform) || !this._isValidString(card_id) ||!this._isValidString(phone_number)) {
            return {status:false,message:"参数有误"};
        }
        return await getUserService().addFollowRecord(args);
    }
    //更新用户信息
    async updateUserInfo(args,event) {
        Log.info('更新用户信息：',args)
        const {card_id,platform,phone_number} = args;
        if (!this._isValidString(platform) || !this._isValidString(card_id) ||!this._isValidString(phone_number)) {
            return {status:false,message:"参数有误"};
        }
        return await getUserService().updateUserInfo(args);
    }

    _isValidString(input) {
        return typeof input === 'string' && input.trim() !== '';
    }
}

UserController.toString = () => '[class UserController]';
module.exports = UserController;
