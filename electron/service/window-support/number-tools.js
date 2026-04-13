'use strict';

function buildSendPhoneUrl(baseUrl, phoneNumber) {
  if (!baseUrl) {
    return '';
  }
  const encodedPhone = encodeURIComponent(String(phoneNumber || '').trim());
  return `${baseUrl}send?phone=${encodedPhone}`;
}

function createNumberFilterScript({ cardId, phoneNumber, platform }) {
  return `
    (function() {
      const cardId = ${JSON.stringify(String(cardId || ''))};
      const phoneNumber = ${JSON.stringify(String(phoneNumber || ''))};
      const platform = ${JSON.stringify(String(platform || ''))};

      setTimeout(() => {
        const node = document.querySelector("div.x12lqup9.x1o1kx08");
        const result = { phone_status: '', message: '' };

        if (node) {
          result.phone_status = 'false';
          result.message = node.textContent;
        } else {
          result.phone_status = 'true';
          result.message = '号码存在存入数据成功';
        }

        window.electronAPI.sendFilterNotify({
          cardId: cardId,
          phoneNumber: phoneNumber,
          platform: platform,
          result: result
        });
      }, 5000);
    })();
  `;
}

async function filterNumber(args, { app, getPlatformUrl, defaultPlatforms }) {
  const { platform, cardId, phoneNumber } = args || {};
  const record = await app.sdb.selectOne('number_record', { platform, phone_number: phoneNumber });
  if (record) {
    const data = {
      platform,
      cardId: record.card_id,
      phoneNumber,
      phoneStatus: record.phone_status,
      status: record.status
    };
    return { status: true, message: '检测成功，存在检测记录', data };
  }

  const url = getPlatformUrl(app.platforms || defaultPlatforms, platform);
  if (!url) {
    return { status: false, message: '未找到对应平台的URL' };
  }

  const view = app.viewsMap.get(cardId);
  if (!view || !view.webContents || view.webContents.isDestroyed()) {
    return { status: false, message: '目标会话不存在或已销毁' };
  }

  const scriptCode = createNumberFilterScript({ cardId, phoneNumber, platform });
  view.webContents.once('did-finish-load', () => {
    view.webContents.executeJavaScript(scriptCode);
  });

  try {
    await view.webContents.loadURL(buildSendPhoneUrl(url, phoneNumber));
    return { status: true, message: '加载成功' };
  } catch (error) {
    return { status: false, message: `加载地址出现错误：${error.message}` };
  }
}

async function getPhoneNumberList(args, { app }) {
  const { platform } = args || {};
  try {
    const data = await app.sdb.select('number_record', { platform });
    return { status: true, message: '查询成功', data };
  } catch (_) {
    return { status: false, message: '查询出错', data: [] };
  }
}

async function deletePhoneNumber(args, { app }) {
  const { platform, phoneNumber } = args || {};
  try {
    await app.sdb.delete('number_record', { platform, phone_number: phoneNumber });
    return { status: true, message: '删除成功' };
  } catch (_) {
    return { status: false, message: '删除出错' };
  }
}

async function sendMessage(args, { app, getPlatformUrl, defaultPlatforms }) {
  const { platform, cardId, phoneNumber } = args || {};
  const url = getPlatformUrl(app.platforms || defaultPlatforms, platform);
  if (!url) {
    return { status: false, message: '未找到对应平台的URL' };
  }

  const view = app.viewsMap.get(cardId);
  if (!view || !view.webContents || view.webContents.isDestroyed()) {
    return { status: false, message: '目标会话不存在或已销毁' };
  }

  try {
    await view.webContents.loadURL(buildSendPhoneUrl(url, phoneNumber));
    return { status: true, message: '加载成功' };
  } catch (error) {
    return { status: false, message: `加载地址出现错误：${error.message}` };
  }
}

module.exports = {
  filterNumber,
  getPhoneNumberList,
  deletePhoneNumber,
  sendMessage,
};
