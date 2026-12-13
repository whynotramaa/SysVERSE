import { createAvatar } from '@oddfolk/avatars';

const cache = new Map<string, string>();

/** Inkfolk portrait for a user. Seeded by user id, so it is stable and never shows initials. */
export function avatarSrc(userId: string, size = 64) {
  const key = `${userId}:${size}`;
  let src = cache.get(key);
  if (!src) {
    src = 'data:image/svg+xml,' + encodeURIComponent(createAvatar({ style: 'ink', seed: userId, size, shape: 'circle', motion: false }));
    if (cache.size > 500) cache.clear();
    cache.set(key, src);
  }
  return src;
}

export function UserAvatar({ userId, name, size = 24 }: { userId: string; name: string; size?: number }) {
  // Rendered at 2x so it stays sharp on dense screens.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="ss-avatar" src={avatarSrc(userId, size * 2)} alt={name} width={size} height={size} />;
}
