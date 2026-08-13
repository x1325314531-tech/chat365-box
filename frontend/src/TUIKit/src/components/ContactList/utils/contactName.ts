import type { ContactInfo } from 'tuikit-atomicx-vue3/chat';

/**
 * Resolve the display name of a contact according to priority:
 * friend remark > nickname > userID.
 */
export function getFriendDisplayName(contact: ContactInfo): string {
  return contact.friendRemark || contact.nickname || contact.userID || '';
}
