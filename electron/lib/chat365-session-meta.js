'use strict';

const CHAT365_CARD_ID_ARG_PREFIX = '--chat365-card-id=';
const CHAT365_PLATFORM_ARG_PREFIX = '--chat365-platform=';
const CHAT365_PLATFORM_URL_ARG_PREFIX = '--chat365-platform-url=';

function buildChat365AdditionalArguments(cardId, platform, platformUrl) {
  const args = [];
  const safeCardId = String(cardId || '').trim();
  const safePlatform = String(platform || '').trim();
  const safePlatformUrl = String(platformUrl || '').trim();
  if (safeCardId) args.push(`${CHAT365_CARD_ID_ARG_PREFIX}${safeCardId}`);
  if (safePlatform) args.push(`${CHAT365_PLATFORM_ARG_PREFIX}${encodeURIComponent(safePlatform)}`);
  if (safePlatformUrl) args.push(`${CHAT365_PLATFORM_URL_ARG_PREFIX}${encodeURIComponent(safePlatformUrl)}`);
  return args;
}

module.exports = {
  CHAT365_CARD_ID_ARG_PREFIX,
  CHAT365_PLATFORM_ARG_PREFIX,
  CHAT365_PLATFORM_URL_ARG_PREFIX,
  buildChat365AdditionalArguments,
};
