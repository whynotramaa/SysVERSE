/**
 * Cross-site request guard for state-changing routes. SameSite=Lax already keeps the session cookie
 * off cross-site POSTs; this closes the gap for browsers that mishandle it and for same-site
 * sibling domains. A request with no Origin header (curl, server to server) is allowed, because
 * it cannot be a browser acting for a signed-in user.
 */
export function isSameOrigin(req: { method: string; headers: { get(name: string): string | null } }, allowed: string[] = []): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  let o: URL;
  try {
    o = new URL(origin);
  } catch {
    return false;
  }
  if (host && o.host === host) return true;
  return allowed.some((a) => {
    try {
      return new URL(a).host === o.host;
    } catch {
      return false;
    }
  });
}
