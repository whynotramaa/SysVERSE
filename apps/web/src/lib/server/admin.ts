import 'server-only';
import { HttpError } from './http';
import type { SessionUser } from './auth';

export function requireAdmin(user: SessionUser | null | undefined) {
  if (!user?.isAdmin) throw new HttpError(403, 'Admins only.');
  return user;
}
