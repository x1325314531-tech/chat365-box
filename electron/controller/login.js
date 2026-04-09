'use strict';

const { loginService } = require('../service/login');

class LoginController {

    async getMachineCode(args, event) {
        try {
            const machineCode = await loginService.getMachineCode();
            return { status: true, message: '操作成功', data: { machineCode } };
        } catch (err) {
            return { status: false, message: `发生错误${err.message}` };
        }
    }

    async saveAuthCode(args, event) {
        try {
            await loginService.saveAuthCode(args, event);
            return { status: true, message: '存储授权码成功' };
        } catch (err) {
            return { status: false, message: '存储授权码发生错误' };
        }
    }

    async saveAuthToken(args, event) {
        try {
            const { token } = args;
            await loginService.saveAuthToken(token);
            return { status: true, message: 'Token保存成功' };
        } catch (err) {
            return { status: false, message: `Token保存失败: ${err.message}` };
        }
    }
}

LoginController.toString = () => '[class LoginController]';
module.exports = LoginController;
