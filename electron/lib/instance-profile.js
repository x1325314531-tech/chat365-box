'use strict';

const { app } = require('electron');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const MIN_USER_ID = 1;
const MAX_USER_ID = 10;
const INSTANCE_PORT_BASE = 47100;

let instanceUserId = MIN_USER_ID;
let instanceIpcServer = null;

function parseUserIdFromArgv(argv = process.argv) {
  const matched = argv.find((arg) => /^--user-id=\d+$/.test(arg));
  if (!matched) {
    return MIN_USER_ID;
  }
  const parsed = Number.parseInt(matched.split('=')[1], 10);
  if (!Number.isFinite(parsed) || parsed < MIN_USER_ID || parsed > MAX_USER_ID) {
    return MIN_USER_ID;
  }
  return parsed;
}

function getInstanceUserId() {
  return instanceUserId;
}

function getInstancePort(userId = instanceUserId) {
  return INSTANCE_PORT_BASE + userId;
}

function getUserDataPathForInstance(userId = instanceUserId) {
  const defaultPath = app.getPath('userData');
  if (userId <= MIN_USER_ID) {
    return defaultPath;
  }
  const parentDir = path.dirname(defaultPath);
  const baseName = path.basename(defaultPath);
  return path.join(parentDir, `${baseName}-User${userId}`);
}

function configureUserDataPath(userId) {
  if (userId > MIN_USER_ID) {
    app.setPath('userData', getUserDataPathForInstance(userId));
  }
}

function bootstrap() {
  instanceUserId = parseUserIdFromArgv();
  configureUserDataPath(instanceUserId);
}

function pingRunningInstance(userId) {
  return new Promise((resolve) => {
    const client = net.createConnection(
      { host: '127.0.0.1', port: getInstancePort(userId) },
      () => {
        client.write('show\n');
        client.end();
        resolve(true);
      }
    );
    client.setTimeout(800, () => {
      client.destroy();
      resolve(false);
    });
    client.on('error', () => resolve(false));
  });
}

function spawnInstance(userId) {
  const exePath = app.getPath('exe');
  const args = [`--user-id=${userId}`];
  if (!app.isPackaged) {
    args.unshift(app.getAppPath());
  }
  spawn(exePath, args, {
    detached: true,
    stdio: 'ignore',
  }).unref();
}

async function launchOrFocusInstance(userId) {
  if (userId === instanceUserId) {
    return { action: 'self' };
  }
  const focused = await pingRunningInstance(userId);
  if (focused) {
    return { action: 'focused' };
  }
  spawnInstance(userId);
  return { action: 'launched' };
}

async function handleDuplicateStartup() {
  const alreadyRunning = await pingRunningInstance(instanceUserId);
  if (alreadyRunning) {
    app.quit();
    return true;
  }
  return false;
}

function startInstanceIpcServer(onShow) {
  if (instanceIpcServer) {
    return instanceIpcServer;
  }

  const server = net.createServer((socket) => {
    socket.on('data', (chunk) => {
      const message = String(chunk || '').trim();
      if (message === 'show' && typeof onShow === 'function') {
        onShow();
      }
    });
  });

  server.listen(getInstancePort(), '127.0.0.1');
  instanceIpcServer = server;
  return server;
}

function stopInstanceIpcServer() {
  if (!instanceIpcServer) {
    return;
  }
  try {
    instanceIpcServer.close();
  } catch (_) {
    // ignore close errors on shutdown
  }
  instanceIpcServer = null;
}

module.exports = {
  MIN_USER_ID,
  MAX_USER_ID,
  bootstrap,
  getInstanceUserId,
  getUserDataPathForInstance,
  parseUserIdFromArgv,
  pingRunningInstance,
  launchOrFocusInstance,
  handleDuplicateStartup,
  startInstanceIpcServer,
  stopInstanceIpcServer,
};
