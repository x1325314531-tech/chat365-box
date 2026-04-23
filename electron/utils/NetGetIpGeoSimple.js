'use strict';

 

const axios = require('axios');
const { logger: Log } = require('ee-core/log');
const { getLanguageByCountry } = require('./NetGetIpGeoLanguage');
const { getFullGeoProviderDefs } = require('./NetGetIpGeoProviders');

const DEFAULT_TIMEOUT_MS = 5000;

/** 与 test3.py 一致：下一轮 round-robin 起始下标（full 池） */
let roundRobinIndexFull = 0;

function toFloat(value) {
    if (value === null || value === undefined) {
        return null;
    }
    if (typeof value === 'number' && !Number.isNaN(value)) {
        return value;
    }
    const valueStr = String(value).trim();
    if (valueStr === '') {
        return null;
    }
    const n = parseFloat(valueStr);
    return Number.isNaN(n) ? null : n;
}

async function getJson(url, timeoutMs = DEFAULT_TIMEOUT_MS, requestJson) {
    Log.info(`[NetGetIpGeoSimple] getJson ${url}`);
    if (typeof requestJson === 'function') {
        const data = await requestJson(url, timeoutMs);
        return { url, data };
    }
    const r = await axios.get(url, {
        timeout: timeoutMs,
        headers: { Accept: 'application/json' },
        responseType: 'json',
        validateStatus: (s) => s >= 200 && s < 300,
    });
    return { url, data: r.data };
}

function normalizeFull(payload, requestUrl) {
    const ip = payload.ip;
    const country = payload.country;
    const city = payload.city;
    const latitude = payload.latitude;
    const longitude = payload.longitude;
    const timezone = payload.timezone;
    if (!ip || !timezone) {
        throw new Error('missing required fields');
    }
    return {
        ip,
        country,
        city,
        latitude: toFloat(latitude),
        longitude: toFloat(longitude),
        timezone,
        url: requestUrl != null && requestUrl !== '' ? requestUrl : '',
    };
}

function buildProviderRunner(def, options = {}) {
    return async function providerRunner() {
        const { url, data } = await getJson(def.url, options.timeoutMs, options.requestJson);
        const parsed = def.parse(data || {});
        return normalizeFull(parsed, url);
    };
}

function getFullProvidersForRoundRobin(options = {}) {
    const defs = getFullGeoProviderDefs();
    const providers = [];
    for (const def of defs) {
        const weight = def.weight;
        if (weight === -1) {
            continue;
        }
        if (weight === 1) {
            providers.push(buildProviderRunner(def, options));
        } else if (weight === 0 && Math.random() > 0.9) {
            providers.push(buildProviderRunner(def, options));
        }
    }
    if (!providers.length) {
        throw new Error('no providers configured');
    }
    return providers;
}

/**
 * @param {Array<function(): Promise<object>>} providers
 * @param {number} [retries=1] 同一轮内除首次外再尝试的次数（retries=1 则理想最多 2 个不同 provider）
 */
async function fetchRoundRobin(providers, retries = 1) {
    if (!providers || !providers.length) {
        throw new Error('no providers configured');
    }
    const n = providers.length;
    const startIndex = roundRobinIndexFull % n;
    let lastError = null; 
    const attemptCount =  parseInt(String(retries), 10)+1;
    
    for (let offset = 0; offset < attemptCount; offset += 1) {
        const providerIndex = (startIndex + offset) % n;
        const provider = providers[providerIndex];
        try {
            const t0 = Date.now();
            const result = await provider();
            Log.info(`[NetGetIpGeoSimple] provider[${providerIndex}/${n}] ${Date.now() - t0}ms`);
            const nextIndex = (providerIndex + 1) % n;
            roundRobinIndexFull = nextIndex;
            return result;
        } catch (e) {
            Log.error(`[NetGetIpGeoSimple] attemptCount: ${attemptCount} , provider[${providerIndex}/${n}] error: ${e.message}`);
            lastError = e;
        }
    }

    const nextIndex = (startIndex + attemptCount) % n;
    roundRobinIndexFull = nextIndex;
    const msg = lastError && lastError.message ? lastError.message : String(lastError);
    throw new Error(`all attempts failed: ${msg}`);
}

/**
 * 获取出口 IP 及国家/城市/经纬度/时区（与 test3.py get_ip_country_city_latitude_longitude_timezone 行为一致）。
 * 重试仅依赖 fetchRoundRobin(retries=1)：同一池内顺序试下一个 provider，与再包一层整轮调用等价冗余，故不再二次 runOnce。
 * @returns {Promise<{ ip: string, country: *, city: *, latitude: number|null, longitude: number|null, timezone: string, url: string, languages: string, fetchedAt: number }>}
 */
async function get_ip_country_city_latitude_longitude_timezone_languages(options = {}) {
    const providers = getFullProvidersForRoundRobin(options);
    const row = await fetchRoundRobin(providers, 1);
    const fetchedAt = Date.now();
    return {
        ...row,
        url: row.url != null && row.url !== '' ? row.url : '',
        languages: getLanguageByCountry(row.country), // 获取语言
        fetchedAt,// 获取时间
    };
}

module.exports = {
    get_ip_country_city_latitude_longitude_timezone_languages,
};
