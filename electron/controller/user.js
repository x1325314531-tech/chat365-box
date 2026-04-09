'use strict';

const { logger } = require('ee-core/log');
const { userService } = require('../service/user');

class UserController {

    async getUserPortrait(args, event) {
        const { card_id, platform, phone_number } = args;
        if (!this._isValidString(platform) || !this._isValidString(card_id) || !this._isValidString(phone_number)) {
            return { status: false, message: '参数有误' };
        }
        return await userService.getUserPortrait(args);
    }

    async addFollowRecord(args, event) {
        const { card_id, platform, phone_number } = args;
        if (!this._isValidString(platform) || !this._isValidString(card_id) || !this._isValidString(phone_number)) {
            return { status: false, message: '参数有误' };
        }
        return await userService.addFollowRecord(args);
    }

    async updateUserInfo(args, event) {
        logger.info('更新用户信息：', args);
        const { card_id, platform, phone_number } = args;
        if (!this._isValidString(platform) || !this._isValidString(card_id) || !this._isValidString(phone_number)) {
            return { status: false, message: '参数有误' };
        }
        return await userService.updateUserInfo(args);
    }

    _isValidString(input) {
        return typeof input === 'string' && input.trim() !== '';
    }
}

UserController.toString = () => '[class UserController]';
module.exports = UserController;
