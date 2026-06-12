(function () {
  'use strict';

  var EXTENSION_ID = 'ophjlpahpchlmihnnnihgmmeilfjmjjc';
  var chromeApi = globalThis.chrome = globalThis.chrome || {};
  var noopEvent = { addListener: function () {}, removeListener: function () {}, hasListener: function () { return false; } };

  function callCallback(callback, value) {
    if (typeof callback === 'function') {
      setTimeout(function () { callback(value); }, 0);
    }
    return Promise.resolve(value);
  }

  function lastCallback(args) {
    var maybeCallback = args[args.length - 1];
    return typeof maybeCallback === 'function' ? maybeCallback : undefined;
  }

  function normalizeKeys(keys) {
    if (keys == null) return null;
    if (Array.isArray(keys)) return keys;
    if (typeof keys === 'string') return [keys];
    if (typeof keys === 'object') return Object.keys(keys);
    return [];
  }

  function storageGet(keys, callback) {
    var result = {};
    var normalizedKeys = normalizeKeys(keys);
    if (normalizedKeys === null) {
      Object.keys(localStorage).forEach(function (key) {
        if (key.indexOf('chat365.line.storage.') === 0) {
          result[key.slice(21)] = JSON.parse(localStorage.getItem(key));
        }
      });
    } else {
      normalizedKeys.forEach(function (key) {
        var raw = localStorage.getItem('chat365.line.storage.' + key);
        if (raw != null) {
          result[key] = JSON.parse(raw);
        } else if (keys && typeof keys === 'object' && !Array.isArray(keys) && Object.prototype.hasOwnProperty.call(keys, key)) {
          result[key] = keys[key];
        }
      });
    }
    return callCallback(callback, result);
  }

  function storageSet(items, callback) {
    Object.keys(items || {}).forEach(function (key) {
      localStorage.setItem('chat365.line.storage.' + key, JSON.stringify(items[key]));
    });
    return callCallback(callback);
  }

  function storageRemove(keys, callback) {
    normalizeKeys(keys).forEach(function (key) {
      localStorage.removeItem('chat365.line.storage.' + key);
    });
    return callCallback(callback);
  }

  chromeApi.runtime = chromeApi.runtime || {};
  chromeApi.runtime.id = chromeApi.runtime.id || EXTENSION_ID;
  chromeApi.runtime.getURL = chromeApi.runtime.getURL || function (path) {
    return 'chrome-extension://' + EXTENSION_ID + '/' + String(path || '').replace(/^\/+/, '');
  };
  chromeApi.runtime.onMessage = chromeApi.runtime.onMessage || noopEvent;
  chromeApi.runtime.sendMessage = chromeApi.runtime.sendMessage || function () { return Promise.resolve(); };

  chromeApi.storage = chromeApi.storage || {};
  chromeApi.storage.local = chromeApi.storage.local || {};
  chromeApi.storage.local.get = chromeApi.storage.local.get || storageGet;
  chromeApi.storage.local.set = chromeApi.storage.local.set || storageSet;
  chromeApi.storage.local.remove = chromeApi.storage.local.remove || storageRemove;
  chromeApi.storage.local.clear = chromeApi.storage.local.clear || function (callback) {
    Object.keys(localStorage).forEach(function (key) {
      if (key.indexOf('chat365.line.storage.') === 0) localStorage.removeItem(key);
    });
    return callCallback(callback);
  };

  chromeApi.tabs = chromeApi.tabs || {};
  chromeApi.tabs.getZoom = function () { return callCallback(lastCallback(arguments), 1); };
  chromeApi.tabs.getCurrent = function () {
    return callCallback(lastCallback(arguments), { id: 1, windowId: 1, active: true, url: location.href });
  };
  chromeApi.tabs.get = function (tabId) {
    var callback = lastCallback(arguments);
    return callCallback(callback, { id: tabId || 1, windowId: 1, active: true, url: location.href });
  };
  chromeApi.tabs.query = function () {
    return callCallback(lastCallback(arguments), [{ id: 1, windowId: 1, active: true, url: location.href }]);
  };
  chromeApi.tabs.onUpdated = chromeApi.tabs.onUpdated || noopEvent;
  chromeApi.tabs.onRemoved = chromeApi.tabs.onRemoved || noopEvent;

  chromeApi.windows = chromeApi.windows || {};
  chromeApi.windows.getCurrent = function () {
    return callCallback(lastCallback(arguments), { id: 1, focused: document.hasFocus(), type: 'normal' });
  };
  chromeApi.windows.update = function (windowId) {
    return callCallback(lastCallback(arguments), { id: windowId || 1, focused: true, type: 'normal' });
  };
  chromeApi.windows.create = function (createData) {
    if (createData && createData.url) {
      location.href = createData.url;
    }
    return callCallback(lastCallback(arguments), { id: 1, tabs: [{ id: 1, windowId: 1, active: true, url: location.href }] });
  };
  chromeApi.windows.onRemoved = chromeApi.windows.onRemoved || noopEvent;

  chromeApi.action = chromeApi.action || {};
  chromeApi.action.onClicked = chromeApi.action.onClicked || noopEvent;
  chromeApi.action.setIcon = chromeApi.action.setIcon || function (details, callback) { return callCallback(callback); };
  chromeApi.action.setBadgeText = chromeApi.action.setBadgeText || function (details, callback) { return callCallback(callback); };
  chromeApi.action.setBadgeBackgroundColor = chromeApi.action.setBadgeBackgroundColor || function (details, callback) { return callCallback(callback); };

  chromeApi.system = chromeApi.system || {};
  chromeApi.system.display = chromeApi.system.display || {};
  chromeApi.system.display.getInfo = chromeApi.system.display.getInfo || function (callback) {
    return callCallback(callback, [{ bounds: { left: 0, top: 0, width: screen.availWidth || innerWidth, height: screen.availHeight || innerHeight } }]);
  };

  chromeApi.downloads = chromeApi.downloads || {};
  chromeApi.downloads.download = chromeApi.downloads.download || function (options, callback) { return callCallback(callback, 0); };
  chromeApi.downloads.onChanged = chromeApi.downloads.onChanged || noopEvent;

  chromeApi.notifications = chromeApi.notifications || {};
  chromeApi.notifications.create = chromeApi.notifications.create || function (id, options, callback) { return callCallback(callback, id || ''); };
  chromeApi.notifications.clear = chromeApi.notifications.clear || function (id, callback) { return callCallback(callback, true); };
  chromeApi.notifications.onClicked = chromeApi.notifications.onClicked || noopEvent;
  chromeApi.notifications.onClosed = chromeApi.notifications.onClosed || noopEvent;

  chromeApi.cookies = chromeApi.cookies || {};
  chromeApi.cookies.get = chromeApi.cookies.get || function (details, callback) { return callCallback(callback, null); };
  chromeApi.cookies.getAll = chromeApi.cookies.getAll || function (details, callback) { return callCallback(callback, []); };
  chromeApi.cookies.set = chromeApi.cookies.set || function (details, callback) { return callCallback(callback, null); };
  chromeApi.cookies.remove = chromeApi.cookies.remove || function (details, callback) { return callCallback(callback, null); };
})();
