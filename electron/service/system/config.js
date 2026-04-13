'use strict';

const { getConfig } = require('ee-core/config');

function getSystemConfig() {
  const config = getConfig() || {};
  return config.system || {};
}

function getSystemFeatureConfig(name) {
  return getSystemConfig()[name] || {};
}

module.exports = {
  getSystemConfig,
  getSystemFeatureConfig,
};
