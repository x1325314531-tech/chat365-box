'use strict';

const { logger } = require('ee-core/log');

/**
 * Chat365 会话库表结构同步（原 legacyApp.initializeDatabase）
 * @param {import('electron').App} app - Electron app，需已挂载 app.sdb
 */
async function initializeChat365Tables(app) {
  const tables = {
    cards: {
      columns: {
        card_id: 'TEXT PRIMARY KEY',
        platform: 'TEXT',
        platform_url: 'TEXT',
        card_name: 'TEXT',
        avatar_url: 'TEXT',
        window_id: 'INTEGER',
        active_status: 'TEXT',
        online_status: 'TEXT',
        show_badge: 'TEXT',
        session_id: 'TEXT',
        my_phone: 'TEXT',
        unread_count: 'INTEGER',
        account_id: 'TEXT',
      },
      constraints: [],
    },
    card_config: {
      columns: {
        card_id: 'TEXT PRIMARY KEY',
        name: 'TEXT',
        user_agent: 'TEXT',
        cookie: 'TEXT',
        proxy_status: 'TEXT',
        proxy_type: 'TEXT',
        proxy_host: 'TEXT',
        proxy_port: 'TEXT',
        proxy_username: 'TEXT',
        proxy_password: 'TEXT',
        fingerprint_switch: 'TEXT',
        browser: 'TEXT',
        os: 'TEXT',
        webgl_metadata: 'TEXT',
        webgl_vendor: 'TEXT',
        webgl_renderer: 'TEXT',
        webgpu: 'TEXT',
        webgl_image: 'TEXT',
        webrtc: 'TEXT',
        timezone: 'TEXT',
        geolocation: 'TEXT',
        geolocation_custom: 'TEXT',
        language: 'TEXT',
        language_custom: 'TEXT',
        resolution: 'TEXT',
        resolution_width: 'TEXT',
        resolution_height: 'TEXT',
        font: 'TEXT',
        font_custom: 'TEXT',
        canvas: 'TEXT',
        audio_context: 'TEXT',
        media_devices: 'TEXT',
        client_rects: 'TEXT',
        speech_voices: 'TEXT',
        cpu_cores: 'TEXT',
        cpu_cores_custom: 'TEXT',
        memory: 'TEXT',
        memory_custom: 'TEXT',
        do_not_track: 'TEXT',
        screen: 'TEXT',
        battery: 'TEXT',
        battery_custom: 'TEXT',
        port_scan_protection: 'TEXT',
        geolocation_latitude: 'TEXT',
        geolocation_longitude: 'TEXT',
        geolocation_accuracy: 'TEXT',
        bluetooth: 'TEXT',
        canvas_custom: 'TEXT',
        audio_context_custom: 'TEXT',
        media_devices_custom: 'TEXT',
        client_rects_custom: 'TEXT',
        speech_voices_custom: 'TEXT',
        webgl_image_custom: 'TEXT',
        webgpu_custom: 'TEXT',
        timezone_custom: 'TEXT',
        bluetooth_custom: 'TEXT',
        port_scan_protection_custom: 'TEXT',
        do_not_track_custom: 'TEXT',
        screen_custom: 'TEXT',
        webrtc_custom: 'TEXT',
      },
      constraints: [],
    },
    number_record: {
      columns: {
        card_id: 'TEXT',
        platform: 'TEXT',
        phone_number: 'TEXT',
        phone_status: 'TEXT',
        message: 'TEXT',
        status: 'TEXT',
      },
      constraints: [
        'PRIMARY KEY(phone_number)',
        'UNIQUE(phone_number, platform)',
      ],
    },
    user_portrait: {
      columns: {
        card_id: 'TEXT',
        platform: 'TEXT',
        nickname: 'TEXT',
        phone_number: 'TEXT',
        country: 'TEXT',
        gender: 'TEXT',
        notes: 'TEXT',
      },
      constraints: [
        'PRIMARY KEY(phone_number)',
        'UNIQUE(phone_number, platform)',
      ],
    },
    follow_up_record: {
      columns: {
        card_id: 'TEXT',
        platform: 'TEXT',
        phone_number: 'TEXT',
        time: 'TEXT',
        content: 'TEXT',
      },
      constraints: [
        'PRIMARY KEY(phone_number)',
        'UNIQUE(phone_number, platform)',
      ],
    },
  };

  for (const [tableName, { columns, constraints }] of Object.entries(tables)) {
    await app.sdb.syncTableStructure(tableName, columns, constraints);
  }
  logger.info('[chat365] 所有表结构同步完成');
}

module.exports = {
  initializeChat365Tables,
};
