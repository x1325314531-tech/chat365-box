'use strict';

const fs = require('fs');
const path = require('path');
const { getDataDir } = require('ee-core/ps');

function connection(fileName) {
  const dir = getDataDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const filePath = path.join(dir, fileName);
  let data = {};
  if (fs.existsSync(filePath)) {
    try {
      data = JSON.parse(fs.readFileSync(filePath, 'utf8')) || {};
    } catch {
      data = {};
    }
  }
  return {
    getItem(key) {
      return data[key];
    },
    setItem(key, value) {
      data[key] = value;
      fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    },
  };
}

module.exports = { connection };
