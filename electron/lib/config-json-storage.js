'use strict';

const fs = require('fs');
const path = require('path');
const { getDataDir } = require('ee-core/ps');

function createJsonStorage(filename) {
  const dir = getDataDir();
  const filePath = path.join(dir, filename);

  function readAll() {
    try {
      if (!fs.existsSync(filePath)) return {};
      const raw = fs.readFileSync(filePath, 'utf8');
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function writeAll(obj) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), 'utf8');
  }

  return {
    getItem(key) {
      return readAll()[key];
    },
    setItem(key, value) {
      const data = readAll();
      data[key] = value;
      writeAll(data);
    },
  };
}

function getConfigJsonStorage() {
  return createJsonStorage('config.json');
}

module.exports = {
  createJsonStorage,
  getConfigJsonStorage,
};
