import { get } from '@/utils/request';

export function getImLoginInfo() {
  return get('/app/im/userSig');
}
