import request from '@/utils/request'

export function getLatestSessionList(params) {
  return request({
    url: '/app/im/chat/latest',
    method: 'get',
    params
  })
}
// 插件列表  无分页
export function getPluginList(params) {
  return request({
    url: '/app/im/chat',
    method: 'get',
    params
  })
}
// 插件列表  有分页
export function getPluginPageList(params) {
  return request({
    url: '/app/im/chat/pagePlugin/v2',
    method: 'get',
    params
  })
}
export function getMessageList(query) {
  return request({
    url: '/app/im/chat/message/list',
    method: 'get',
    params: query
  })
}

export function searchHistory(data) {
  return request({
    url: '/app/im/chat/searchHistory',
    method: 'post',
    data
  })
}

export function getDictListData(dictType) {
  return request({
    url: '/app/dict/listData',
    method: 'get',
    params: { dictType }
  })
}

export function readSession(sessionId) {
  return request({
    url: `/app/im/chat/read/${sessionId}`,
    method: 'post'
  })
}

export function acceptSession(sessionId) {
  return request({
    url: `/app/im/chat/accept/${sessionId}`,
    method: 'post'
  })
}
export function getLanguageList(params) { 
  return request({
    url: '/app/languageList/languageList',
    method: 'get',
    params
  })
}

export function imTranslation (data) { 
  return request({ 
    url:'/app/translate',
    method: 'post',
    data
  })
}

export function editRemark(data) {
  return request({
    url: '/app/im/chat/editRemark',
    method: 'put',
    data
  })
}

// 允许客户端上传文件
export function allowUpload(sessionId) {
  return request({
    url: `/app/im/chat/allowUpload/${sessionId}`,
    method: 'post'
  })
}

// 禁止客户端上传文件
export function disallowUpload(sessionId) {
  return request({
    url: `/app/im/chat/disallowUpload/${sessionId}`,
    method: 'post'
  })
}

// 查询客户端是否可以上传文件
export function canUpload(sessionId) {
  return request({
    url: `/app/im/chat/canUpload/${sessionId}`,
    method: 'get'
  })
}

export function revokeMessage(messageId) {
  return request({
    url: `/app/im/chat/revoke/${messageId}`,
    method: 'put'
  })
}

/** 按账号 ID 批量查询资料（路径参数逗号分隔） */
export function getAccountProfilesByIds(accountIds) {
  console.log('accountIds',accountIds);
  
  const ids = (Array.isArray(accountIds) ? accountIds : [accountIds])
    .filter((id) => id != null && id !== '')
    .map(String);
  const unique = [...new Set(ids)];
  if (!unique.length) {
    return Promise.resolve({ data: [] });
  }
  return request({
    url: `/app/accountProfiles/listbyIds/${unique.join(',')}`,
    method: 'get'
  });
}

/**AI翻译 */
export function aiAgentChatTranslate (data) {
  return request({ 
    url:'/app/agentChat/translate',  
    method: 'post',  
    data 
  })
}
