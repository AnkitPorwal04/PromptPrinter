/**
 * The one object path in the bucket `avatars` that an account can occupy.
 *
 * Profile pictures can't be uploaded: the bucket is private and has no write rights for accounts (migration 0048). Old objects may
 * still exist, so deleting an account removes exactly this path (`app/api/account/route.ts`).
 */
export function avatarStoragePath(userId: string): string {
  return `${userId}/avatar`;
}
