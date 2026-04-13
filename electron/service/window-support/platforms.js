'use strict';

const { DEFAULT_PLATFORMS } = require('../../bootstrap/defaults');

function getPlatformUrl(platforms, platform) {
  return platforms.find((item) => item.platform.toLowerCase() === String(platform || '').toLowerCase())?.url;
}

module.exports = {
  DEFAULT_PLATFORMS,
  getPlatformUrl,
};
