'use strict';

/**
 * 统一维护 Geo provider 地址与解析逻辑。
 * parse(data) 返回标准字段：
 * { ip, country, city, latitude, longitude, timezone }
 */
const FULL_PROVIDER_DEFS = [
  {
    id: 1,
    name: 'ip-api.com',
    url: 'http://ip-api.com/json?lang=en',
    weight: 1,
    parse: (data = {}) => ({
      ip: data.query,
      country: data.country,
      city: data.city,
      latitude: data.lat,
      longitude: data.lon,
      timezone: data.timezone,
    }),
  },
  {
    id: 2,
    name: 'geo.kamero.ai',
    url: 'https://geo.kamero.ai/api/geo',
    weight: 1,
    parse: (data = {}) => ({
      ip: data.ip,
      country: data.country,
      city: data.city,
      latitude: data.latitude,
      longitude: data.longitude,
      timezone: data.timezone,
    }),
  },
  {
    id: 3,
    name: 'myip.foo',
    url: 'https://myip.foo/api',
    weight: 1,
    parse: (data = {}) => ({
      ip: data.ip,
      country: data.location && typeof data.location === 'object' ? data.location.country : '',
      city: data.location && typeof data.location === 'object' ? data.location.city : '',
      latitude: data.location && typeof data.location === 'object' ? data.location.latitude : null,
      longitude: data.location && typeof data.location === 'object' ? data.location.longitude : null,
      timezone: data.location && typeof data.location === 'object' ? data.location.timezone : '',
    }),
  },
  {
    id: 4,
    name: 'ip.sb',
    url: 'https://api.ip.sb/geoip',
    weight: 1,
    parse: (data = {}) => ({
      ip: data.ip,
      country: data.country,
      city: data.city,
      latitude: data.latitude,
      longitude: data.longitude,
      timezone: data.timezone,
    }),
  },
  {
    id: 5,
    name: 'ipwho.is',
    url: 'https://ipwho.is/',
    weight: 1,
    parse: (data = {}) => ({
      ip: data.ip,
      country: data.country,
      city: data.city,
      latitude: data.latitude,
      longitude: data.longitude,
      timezone: (data.timezone && typeof data.timezone === 'object') ? data.timezone.id : data.timezone,
    }),
  },
  {
    id: 6,
    name: 'ipinfo.io',
    url: 'https://ipinfo.io/json',
    weight: 1,
    parse: (data = {}) => {
      const loc = typeof data.loc === 'string' && data.loc.includes(',') ? data.loc.split(',', 2) : [];
      return {
        ip: data.ip,
        country: data.country,
        city: data.city,
        latitude: loc[0] ? String(loc[0]).trim() : null,
        longitude: loc[1] ? String(loc[1]).trim() : null,
        timezone: data.timezone,
      };
    },
  },
  {
    id: 7,
    name: 'ipbase.com',
    url: 'https://api.ipbase.com/v1/json/',
    weight: 0,
    parse: (data = {}) => ({
      ip: data.ip,
      country: data.country_name != null ? data.country_name : data.country,
      city: data.city,
      latitude: data.latitude,
      longitude: data.longitude,
      timezone: data.time_zone || data.time_zone_name || data.timezone,
    }),
  },
  {
    id: 8,
    name: 'ipapi.co',
    url: 'https://ipapi.co/json/',
    weight: 0,
    parse: (data = {}) => ({
      ip: data.ip,
      country: data.country_name != null ? data.country_name : data.country,
      city: data.city,
      latitude: data.latitude,
      longitude: data.longitude,
      timezone: data.timezone,
    }),
  },
];

function getFullGeoProviderDefs() {
  return FULL_PROVIDER_DEFS;
}

function getSessionGeoProviderDefs() {
  // 会话网络栈 fetch 用于注入脚本场景，按 id 顺序返回，避免字符串匹配出错。
  const orderIds = [ 2, 3, 4, 5, 6 ];
  const mapById = new Map(FULL_PROVIDER_DEFS.map((d) => [d.id, d]));
  return orderIds.map((id) => mapById.get(id)).filter(Boolean);
}

module.exports = {
  getFullGeoProviderDefs,
  getSessionGeoProviderDefs,
};