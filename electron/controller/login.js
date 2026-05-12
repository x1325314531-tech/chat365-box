'use strict';

const { Controller } = require('../lib/framework');
const { getLoginService } = require('../lib/runtime');
/**
 * example
 * @class
 */
class LoginController extends Controller {

    constructor(ctx) {
        super(ctx);
    }


    /**
     * 所有方法接收两个参数
     * @param args 前端传的参数
     * @param event - ipc通信时才有值。详情见：控制器文档
     */

    async getMachineCode (args,event) {
        try{
            const machineCode = await getLoginService().getMachineCode();
            return {status:true,message:'操作成功',data: {machineCode:machineCode}};
        }catch(err){
            return {status:false,message:`发生错误${err.message}`};
        }

    }

    async saveAuthCode (args,event) {
        try {
            await getLoginService().saveAuthCode(args,event);
            return {status:true,message:'存储授权码成功'}
        }catch(err){
            return {status:false,message:'存储授权码发生错误'}
        }
    }

    async saveAuthToken (args, event) {
        try {
            await getLoginService().saveAuthToken(args);
            return {status:true,message:'Token保存成功'};
        } catch(err) {
            return {status:false,message:`Token保存失败: ${err.message}`};
        }
    }

    async saveUserInfo (args, event) {
        try {
            await getLoginService().saveUserInfo(args);
            return {status:true,message:'用户信息保存成功'};
        } catch(err) {
            return {status:false,message:`用户信息保存失败: ${err.message}`};
        }
    }

    async getUserInfo (args, event) {
        try {
            const userInfo = await getLoginService().getUserInfo();
            return {status:true,message:'操作成功',data: userInfo};
        } catch(err) {
            return {status:false,message:`获取用户信息失败: ${err.message}`};
        }
    }



}

LoginController.toString = () => '[class LoginController]';
module.exports = LoginController;
