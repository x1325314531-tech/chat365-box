'use strict';

 

const axios = require('axios');
const { logger: Log } = require('ee-core/log');
const { getLanguageByCountry } = require('./getLanguageByCountry');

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

async function getJson(url, timeoutMs = DEFAULT_TIMEOUT_MS) {
    Log.info(`[NetGetIpGeoSimple] getJson ${url}`);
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

async function providerIpApi() {
    const { url, data } = await getJson('http://ip-api.com/json?lang=en');
    return normalizeFull({
        ip: data.query,
        country: data.country,
        city: data.city,
        latitude: data.lat,
        longitude: data.lon,
        timezone: data.timezone,
    }, url);
}

async function providerGeoKamero() {
    const { url, data } = await getJson('https://geo.kamero.ai/api/geo');
    return normalizeFull({
        ip: data.ip,
        country: data.country,
        city: data.city,
        latitude: data.latitude,
        longitude: data.longitude,
        timezone: data.timezone,
    }, url);
}

async function providerMyipFoo() {
    const { url, data } = await getJson('https://myip.foo/api');
    const location = data && typeof data === 'object' && data.location && typeof data.location === 'object'
        ? data.location
        : {};
    return normalizeFull({
        ip: data.ip,
        country: location.country,
        city: location.city,
        latitude: location.latitude,
        longitude: location.longitude,
        timezone: location.timezone,
    }, url);
}

async function providerIpSb() {
    const { url, data } = await getJson('https://api.ip.sb/geoip');
    return normalizeFull({
        ip: data.ip,
        country: data.country,
        city: data.city,
        latitude: data.latitude,
        longitude: data.longitude,
        timezone: data.timezone,
    }, url);
}

async function providerIpwhoIs() {
    const { url, data } = await getJson('https://ipwho.is/');
    let timezone = null;
    const tzObj = data.timezone;
    if (tzObj && typeof tzObj === 'object') {
        timezone = tzObj.id;
    } else if (typeof tzObj === 'string') {
        timezone = tzObj;
    }
    return normalizeFull({
        ip: data.ip,
        country: data.country,
        city: data.city,
        latitude: data.latitude,
        longitude: data.longitude,
        timezone,
    }, url);
}

async function providerIpinfoIo() {
    const { url, data } = await getJson('https://ipinfo.io/json');
    const loc = data.loc;
    let latitude = null;
    let longitude = null;
    if (typeof loc === 'string' && loc.includes(',')) {
        const [left, right] = loc.split(',', 2);
        latitude = left.trim();
        longitude = right.trim();
    }
    return normalizeFull({
        ip: data.ip,
        country: data.country,
        city: data.city,
        latitude,
        longitude,
        timezone: data.timezone,
    }, url);
}

async function providerIpapiCo() {
    const { url, data } = await getJson('https://ipapi.co/json/');
    return normalizeFull({
        ip: data.ip,
        country: data.country_name != null ? data.country_name : data.country,
        city: data.city,
        latitude: data.latitude,
        longitude: data.longitude,
        timezone: data.timezone,
    }, url);
}

async function providerIpbase() {
    const { url, data } = await getJson('https://api.ipbase.com/v1/json/');
    return normalizeFull({
        ip: data.ip,
        country: data.country_name != null ? data.country_name : data.country,
        city: data.city,
        latitude: data.latitude,
        longitude: data.longitude,
        timezone: data.time_zone || data.time_zone_name || data.timezone,
    }, url);
}

/** 与 test3.py _PROVIDERS_FULL_WEIGHTED 一致：[name, fn, weight]，weight -1 跳过，0 约 10% 入池 */
const PROVIDERS_FULL_WEIGHTED = [
    ['ip-api.com', providerIpApi, 1],
    ['geo.kamero.ai', providerGeoKamero, 1],
    ['myip.foo', providerMyipFoo, 1],
    ['ip.sb', providerIpSb, 1],
    ['ipwho.is', providerIpwhoIs, 1],
    ['ipinfo.io', providerIpinfoIo, 1],
    ['ipbase.com', providerIpbase, 0],
    ['ipapi.co', providerIpapiCo, 0],
];

function getFullProvidersForRoundRobin() {
    const providers = [];
    for (const [, provider, weight] of PROVIDERS_FULL_WEIGHTED) {
        if (weight === -1) {
            continue;
        }
        if (weight === 1) {
            providers.push(provider);
        } else if (weight === 0 && Math.random() > 0.9) {
            providers.push(provider);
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
async function get_ip_country_city_latitude_longitude_timezone_languages() {
    const providers = getFullProvidersForRoundRobin();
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
