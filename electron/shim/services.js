'use strict';

const WindowService = require('../service/window');
const UserService = require('../service/user');
const LoginService = require('../service/login');
const ExampleService = require('../service/example');
const UpdaterService = require('../service/updater');

const instances = {};
const emptyCtx = {};

function get(name) {
  if (instances[name]) {
    return instances[name];
  }
  let inst;
  switch (name) {
    case 'window':
      inst = new WindowService(emptyCtx);
      break;
    case 'user':
      inst = new UserService(emptyCtx);
      break;
    case 'login':
      inst = new LoginService(emptyCtx);
      break;
    case 'example':
      inst = new ExampleService(emptyCtx);
      break;
    case 'updater':
      inst = new UpdaterService(emptyCtx);
      break;
    default:
      throw new Error(`[shim/services] unknown service: ${name}`);
  }
  instances[name] = inst;
  return inst;
}

module.exports = { get };
