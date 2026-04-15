'use strict';
const { get_ip_country_city_latitude_longitude_timezone_languages } = require('../../utils/NetGetIpGeoSimple');

async function getIPInfo({ axios, Log }) { 
    // —— 原 ipapi.co 直连（已停用，保留备查）——
    // try {
    //   const response = await axios.get('https://ipapi.co/json/', { timeout: 10000 });
    //   if (response.status === 200 && response.data) {
    //     if (response.data.error) {
    //       return { status: false, message: response.data.reason || 'IP信息查询失败' };
    //     }
    //     const normalizedData = {
    //       timezone: response.data.timezone,
    //       latitude: response.data.latitude,
    //       longitude: response.data.longitude,
    //       country: response.data.country_name,
    //       country_code: response.data.country_code,
    //       city: response.data.city,
    //       languages: response.data.languages,
    //       ip: response.data.ip,
    //     };
    //     return { status: true, data: normalizedData };
    //   }
    //   return { status: false, message: '请求失败' };
    // } catch (error) {
    //   Log.error('Main process fetch IP info error:', error);
    //   return { status: false, message: error.message };
    // }

    try {
      const row = await get_ip_country_city_latitude_longitude_timezone_languages();
      Log.info(`[getIPInfo] ${JSON.stringify(row)}`);
      const pick = (v) => (v != null && v !== '' ? v : '');
      const normalizedData = {
        ip: pick(row.ip),
        country: pick(row.country),
        city: pick(row.city),
        latitude: row.latitude != null && row.latitude !== '' ? row.latitude : '',
        longitude: row.longitude != null && row.longitude !== '' ? row.longitude : '',
        timezone: pick(row.timezone),
        country_code: '',
        languages: pick(row.languages),
        url: pick(row.url),
        fetchedAt: pick( row.fetchedAt ) ,
      };

      return { status: true, data: normalizedData };
    } catch (error) {
      Log.error('Main process fetch IP info error:', error);
      return { status: false, message: error.message };
    }
}

async function getBluetoothInfo({ execPromise, Log }) {
  try {
    const si = require('systeminformation');
    let bluetoothInfo = {
      available: false,
      devices: [],
      features: 0,
      hash: ''
    };

    if (process.platform === 'win32') {
      try {
        const { stdout } = await execPromise('powershell -Command "Get-PnpDevice -Class Bluetooth | Where-Object { $_.Status -eq \'OK\' -and $_.FriendlyName -notlike \'*Enumerator*\' -and $_.FriendlyName -notlike \'*枚举器*\' } | Select-Object -ExpandProperty FriendlyName"');
        if (stdout && stdout.trim()) {
          const devs = stdout.trim().split(/\r?\n/).map((item) => item.trim()).filter((item) => item);
          bluetoothInfo.devices = devs;
          bluetoothInfo.available = devs.length > 0;
        }
      } catch (error) {
        Log.error('PowerShell get bluetooth failed:', error);
      }
    }

    if (bluetoothInfo.devices.length === 0) {
      const siDevs = await si.bluetoothDevices();
      if (siDevs && siDevs.length > 0) {
        bluetoothInfo.devices = siDevs.map((device) => device.name || device.deviceName || 'Unknown Device');
        bluetoothInfo.available = true;
      }
    }

    bluetoothInfo.features = 4;
    const hashSource = bluetoothInfo.devices.join(',') + process.platform;
    let hash = 0;
    for (let i = 0; i < hashSource.length; i++) {
      hash = ((hash << 5) - hash) + hashSource.charCodeAt(i);
      hash |= 0;
    }
    bluetoothInfo.hash = Math.abs(hash).toString(16).substring(0, 8);

    return { status: true, data: bluetoothInfo };
  } catch (error) {
    Log.error('getBluetoothInfo error:', error);
    return { status: false, message: error.message };
  }
}

function buildProxyValidationError() {
  return {
    status: false,
    message: '请先填写主机与端口',
    elapsedSec: '0.0',
    elapsedMs: 0,
  };
}

function buildNoProxyProtocolError() {
  return {
    status: false,
    message: '多线路检测须选择 HTTP/HTTPS/SOCKS5 代理协议',
    elapsedSec: '0.0',
    elapsedMs: 0,
  };
}

async function runFetchIpGeoByService(args, { runFetchIpGeo }) {
  const {
    proxyStatus,
    proxy: proxyType,
    host,
    port,
    username,
    password,
    forceDirect,
    forceProxy,
  } = args || {};

  const base = {
    raceCount: 2,
    timeoutMs: 20000,
  };

  if (forceDirect === true) {
    return runFetchIpGeo({ ...base, useProxy: false });
  }

  if (forceProxy === true) {
    const pType = String(proxyType || 'noProxy').toLowerCase();
    if (pType === 'noproxy') {
      return buildNoProxyProtocolError();
    }
    const h = String(host || '').trim();
    const pt = parseInt(String(port || '').trim(), 10);
    if (!h || Number.isNaN(pt)) {
      return buildProxyValidationError();
    }
    return runFetchIpGeo({
      ...base,
      useProxy: true,
      proxyType: pType,
      host: h,
      port: pt,
      username,
      password,
    });
  }

  const useProxy = proxyStatus === 'true' || proxyStatus === true;
  const pType = String(proxyType || 'noProxy').toLowerCase();
  if (!useProxy || pType === 'noproxy') {
    return runFetchIpGeo({ ...base, useProxy: false });
  }

  const h = String(host || '').trim();
  const pt = parseInt(String(port || '').trim(), 10);
  if (!h || Number.isNaN(pt)) {
    return buildProxyValidationError();
  }

  return runFetchIpGeo({
    ...base,
    useProxy: true,
    proxyType: pType,
    host: h,
    port: pt,
    username,
    password,
  });
}

module.exports = {
  getIPInfo,
  getBluetoothInfo,
  runFetchIpGeoByService,
};
