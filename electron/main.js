require('./lib/instance-profile').bootstrap();

const { app: electronApp } = require('electron');
const { applyChromiumFeatureFlags } = require('./bootstrap/chromium-feature-flags');
// 必须在 app ready / ElectronEgg 启动前设置，否则 disable-features 不生效。
// 禁用 WebAuthn/Passkey：否则 x.com 会调起 Windows「使用通行密钥登录」，
// 并提示请求来自不受信任的 electron.exe，登录易被风控限流。
applyChromiumFeatureFlags(electronApp);

const { ElectronEgg } = require('ee-core');
const { Lifecycle } = require('./lifecycle');
const { preload } = require('./preload');

const app = new ElectronEgg();

const life = new Lifecycle();
app.register('ready', life.ready);
app.register('electron-app-ready', life.electronAppReady);
app.register('window-ready', life.windowReady);
app.register('before-close', life.beforeClose);

app.register('preload', preload);

app.run();