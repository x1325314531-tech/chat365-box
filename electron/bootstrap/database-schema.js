'use strict';

const CHAT365_TABLES = {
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
      sort_order: 'INTEGER',     
    },
    constraints: [] 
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
      webrtc_custom: 'TEXT'
    },
    constraints: []
  },
  number_record: {
    columns: {
      card_id: 'TEXT',
      platform: 'TEXT',
      phone_number: 'TEXT',
      phone_status: 'TEXT',
      message: 'TEXT',
      status: 'TEXT'
    },
    constraints: [
      'PRIMARY KEY(phone_number)',
      'UNIQUE(phone_number, platform)'
    ]
  },
  user_portrait: {
    columns: {
      card_id: 'TEXT',
      platform: 'TEXT',
      nickname: 'TEXT',
      phone_number: 'TEXT',
      country: 'TEXT',
      gender: 'TEXT',
      notes: 'TEXT'
    },
    constraints: [
      'PRIMARY KEY(phone_number)',
      'UNIQUE(phone_number, platform)'
    ]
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
      'UNIQUE(phone_number, platform)'
    ]
  },
  whatsapp_sent_messages: {
    columns: {
      translatedText: 'TEXT PRIMARY KEY',
      originalText: 'TEXT',
      timestamp: 'INTEGER'
    },
    constraints: []
  },
  whatsapp_translation_cache: {
    columns: {
      cacheKey: 'TEXT PRIMARY KEY',
      originalText: 'TEXT',
      translatedText: 'TEXT',
      fromLang: 'TEXT',
      toLang: 'TEXT',
      timestamp: 'INTEGER'
    },
    constraints: []
  },
  translate_cache_receive: { 
    columns: {
      cache_key: 'TEXT PRIMARY KEY',
      to_lang: 'TEXT',
      source_text: 'TEXT',
      translated_text: 'TEXT',
      hit_count: 'INTEGER',
      created_at: 'INTEGER',
      updated_at: 'INTEGER'
    },
    constraints: []
  },
  /** FaceBook 独立翻译配置（键 fb_${userId}_${messengerChatId}，config_json 为 translateConfigNew 形状快照） */
  translate_config_session: {
    columns: {
      session_key: 'TEXT PRIMARY KEY',
      config_json: 'TEXT',
      updated_at: 'INTEGER',
    },
    constraints: [],
  },
  script_guide_persona_config: {
    columns: {
      config_key: 'TEXT PRIMARY KEY',
      platform: 'TEXT',
      account_id: 'TEXT',
      user_id: 'TEXT',
      session_id: 'TEXT',
      config_json: 'TEXT',
      updated_at: 'INTEGER',
    },
    constraints: [],
  },
  persona_script_history_photo_cache: {
    columns: {
      cache_key: 'TEXT PRIMARY KEY',
      platform: 'TEXT',
      conversation_id: 'TEXT',
      message_id: 'TEXT',
      image_src_hash: 'TEXT',
      image_src: 'TEXT',
      cdn_url: 'TEXT',
      created_at: 'INTEGER',
      updated_at: 'INTEGER',
    },
    constraints: [],
  },
  whatsapp_user_persona: {
    columns: {
      phone: 'TEXT PRIMARY KEY',
      nickname: 'TEXT',
      sex: 'TEXT',
      occupation: 'TEXT',
      tag: 'TEXT',
      timestamp: 'INTEGER'
    },
    constraints: []
  },
  /** Messenger 用户画像本地缓存：app_id 为线程 ChatId（与 UserPersona appId 一致），大数字一律 TEXT */
  user_profile: {
    columns: {
      app_id: 'TEXT PRIMARY KEY', 
      nick_name: 'TEXT',
      platform: 'TEXT',
      profile_data: 'TEXT',
      user_id: 'TEXT',
      chat_id: 'TEXT',
      opt_time: 'INTEGER',
      sync_time: 'INTEGER',
    },
    constraints: [],
  },
  whatsapp_voice_cache: {
    columns: {
      msgId: 'TEXT PRIMARY KEY',
      uuid: 'TEXT',
      path: 'TEXT',
      sourceText: 'TEXT',
      translationText: 'TEXT',
      timestamp: 'INTEGER'
    },
    constraints: []
  },
  whatsapp_session_ai_config: {
    columns: {
      chatId: 'TEXT PRIMARY KEY',
      config: 'TEXT',
      updatedAt: 'INTEGER'
    },
    constraints: []
  },
  storage_migration_status: {
    columns: {
      dbName: 'TEXT PRIMARY KEY',
      status: 'TEXT',
      migratedAt: 'INTEGER'
    },
    constraints: []
  },
  translation_configs: {
    columns: {
      id: 'INTEGER PRIMARY KEY AUTOINCREMENT',
      account_id: 'VARCHAR(50) NOT NULL',
      platform_id: 'VARCHAR(50) NOT NULL',
      session_id: 'VARCHAR(100) NOT NULL',
      config_data: 'TEXT NOT NULL',
      updated_at: 'DATETIME DEFAULT CURRENT_TIMESTAMP'
    },
    constraints: []
  },
  /** 本地分片上传任务（支持软件重启后续传） */
  file_upload_task: {
    columns: {
      task_id: 'TEXT PRIMARY KEY',
      record_id: 'INTEGER',
      business_id: 'TEXT',
      record_type: 'TEXT',
      file_path: 'TEXT',
      file_name: 'TEXT',
      content_type: 'TEXT',
      file_size: 'INTEGER',
      part_size: 'INTEGER',
      total_parts: 'INTEGER',
      uploaded_bytes: 'INTEGER',
      status: 'TEXT',
      error_message: 'TEXT',
      /** 源文件创建时间（毫秒），用于克隆时间展示 */
      file_created_at: 'INTEGER',
      created_at: 'INTEGER',
      updated_at: 'INTEGER',
      completed_at: 'INTEGER',
    },
    constraints: [],
  },
  /** 本地已成功上传分片（ETag 供 complete / 续传） */
  file_upload_part: {
    columns: {
      id: 'TEXT PRIMARY KEY',
      task_id: 'TEXT',
      part_number: 'INTEGER',
      etag: 'TEXT',
      size: 'INTEGER',
      status: 'TEXT',
      updated_at: 'INTEGER',
    },
    constraints: [],
  },
  /** 本地文件下载任务（支持断点续传） */
  file_download_task: {
    columns: {
      task_id: 'TEXT PRIMARY KEY',
      record_id: 'INTEGER',
      file_name: 'TEXT',
      file_size: 'INTEGER',
      save_path: 'TEXT',
      temp_path: 'TEXT',
      downloaded_bytes: 'INTEGER',
      status: 'TEXT',
      error_message: 'TEXT',
      created_at: 'INTEGER',
      updated_at: 'INTEGER',
      completed_at: 'INTEGER',
    },
    constraints: [],
  },
  /** 会话克隆-还原结果（按 cardId 记录最近一次还原） */
  partition_restore_record: {
    columns: {
      card_id: 'TEXT PRIMARY KEY',
      platform: 'TEXT',
      /** success | partial */
      status: 'TEXT',
      /** 还原版本（云版本 createTime 原文或时间戳） */
      cloud_version: 'TEXT',
      cloud_record_id: 'INTEGER',
      /** 还原操作成功时间（毫秒） */
      restored_at: 'INTEGER',
      skipped_count: 'INTEGER',
      /** 跳过文件相对路径清单 JSON 数组 */
      skipped_files: 'TEXT',
      message: 'TEXT',
      updated_at: 'INTEGER',
    },
    constraints: [],
  },
  /** 克隆/还原流水线意图（重启后续跑；粗粒度 phase） */
  partition_pipeline_job: {
    columns: {
      /** clone:cardId | restore:cardId */
      id: 'TEXT PRIMARY KEY',
      card_id: 'TEXT',
      /** clone | restore */
      job_type: 'TEXT',
      platform: 'TEXT',
      card_name: 'TEXT',
      /** clone: backup|upload ; restore: download|apply */
      phase: 'TEXT',
      /** running | error */
      status: 'TEXT',
      /** 关联上传/下载 taskId */
      ref_task_id: 'TEXT',
      record_id: 'INTEGER',
      cloud_version: 'TEXT',
      zip_path: 'TEXT',
      created_at: 'INTEGER',
      updated_at: 'INTEGER',
    },
    constraints: [],
  },
};

async function initializeChat365Database(app) {
  for (const [tableName, { columns, constraints }] of Object.entries(CHAT365_TABLES)) {
    await app.sdb.syncTableStructure(tableName, columns, constraints);
  }

  try {
    app.sdb.db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_account_platform_session 
        ON translation_configs (account_id, platform_id, session_id)
    `);
  } catch (err) {
    console.error('Failed to create index for translation_configs:', err);
  }
}

module.exports = {
  CHAT365_TABLES,
  initializeChat365Database,
};
