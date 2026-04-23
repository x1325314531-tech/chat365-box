'use strict';

const { logger: Log } = require('ee-core/log');
const { get_ip_country_city_latitude_longitude_timezone_languages } = require('./NetGetIpGeoSimple');
const {
    gost_getSystemProxyForUrl,
    gost_buildProxyNodeUrl,
    gost_ensureGostProxyChain,
    gost_stopGostProxyChain,
    gost_fetchTextViaProxyNode,
} = require('./TwoLevelProxyChain');

const DEFAULT_TIMEOUT_MS = 20000;

function formatElapsedSec(ms) {
    const sec = Number(ms) / 1000;
    if (Number.isNaN(sec) || sec < 0) {
        return '0.0';
    }
    return sec.toFixed(1);
}

function normalizeResultRow(row = {}) {
    return {
        status: true,
        message: 'OK',
        exitIp: row.ip || '',
        country: row.country || '未知',
        region: row.region || '',
        city: row.city || '',
        source: row.source || 'full-round-robin',
        sourceLabel: row.sourceLabel || row.url || '',
        ipv6OnlyCountry: false,
        direct: row.direct === true,
    };
}

async function fetchByProxyChain(opts = {}) {
    const proxyType = String(opts.proxyType || opts.proxy || 'http').toLowerCase();
    const host = String(opts.host || '').trim();
    const port = parseInt(String(opts.port || '').trim(), 10);
    const username = String(opts.username || '').trim();
    const password = String(opts.password || '').trim();
    if (!host || Number.isNaN(port)) {
        throw new Error('代理已启用但未填写主机或端口');
    }

    const timeoutMs = opts.timeoutMs != null ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;
    const gostCtx = { _gostPromise: null, _gostProc: null, _gostProxyUrl: null };

    try {
        const customProxyNodeUrl = gost_buildProxyNodeUrl({ proxyType, host, port, username, password });
        const row = await get_ip_country_city_latitude_longitude_timezone_languages({
            timeoutMs,
            requestJson: async (url) => {
                const systemProxyNodeUrl = await gost_getSystemProxyForUrl(url).catch(() => null);
                let bodyText = '';
                if (systemProxyNodeUrl) {
                    const localProxyUrl = await gost_ensureGostProxyChain(gostCtx, systemProxyNodeUrl, customProxyNodeUrl, timeoutMs);
                    bodyText = await gost_fetchTextViaProxyNode(url, localProxyUrl);
                } else {
                    bodyText = await gost_fetchTextViaProxyNode(url, customProxyNodeUrl);
                }
                return JSON.parse(String(bodyText || '{}'));
            },
        });
        return {
            ip: row.ip || '',
            country: row.country || '未知',
            region: '',
            city: row.city || '',
            source: 'simple-proxy',
            sourceLabel: row.url || '',
            direct: false,
        };
    } finally {
        gost_stopGostProxyChain(gostCtx);
    }
}

async function fetchIpGeo(opts = {}) {
    const startedAt = Date.now();
    const useProxy = opts.useProxy === true || opts.useProxy === 'true';
    const proxyType = String(opts.proxyType || opts.proxy || 'http').toLowerCase();

    try {
        let row;
        if (!useProxy || proxyType === 'noproxy') {
            const simple = await get_ip_country_city_latitude_longitude_timezone_languages();
            row = {
                ip: simple.ip,
                country: simple.country,
                region: '',
                city: simple.city,
                source: 'simple',
                sourceLabel: simple.url || '',
                direct: true,
            };
        } else {
            Log.info('[NetGetIpGeoGost] 使用代理获取地理信息');
            row = await fetchByProxyChain(opts);
        }

        const result = normalizeResultRow(row);
        const elapsedMs = Date.now() - startedAt;
        return {
            ...result,
            elapsedMs,
            elapsedSec: formatElapsedSec(elapsedMs),
        };
    } catch (error) {
        const elapsedMs = Date.now() - startedAt;
        return {
            status: false,
            message: error && error.message ? error.message : String(error),
            elapsedMs,
            elapsedSec: formatElapsedSec(elapsedMs),
            direct: !useProxy || proxyType === 'noproxy',
        };
    }
}

module.exports = {
    fetchIpGeo,
};
