import request from '@/utils/request'

export function getGroupChatList(params) {
  return request({
    url: '/app/chat/group/myList',
    method: 'get',
    params
  })
}

export function getGroupChatDetail(groupId) {
  return request({
    url: `/app/chat/group/${encodeURIComponent(groupId)}`,
    method: 'get'
  })
}
