import { describe, expect, it } from 'vitest';
import { isSameOrigin } from '../src/lib/origin';

const req = (method: string, h: Record<string, string>) => ({ method, headers: { get: (n: string) => h[n.toLowerCase()] ?? null } });

describe('isSameOrigin', () => {
  it('lets reads through', () => expect(isSameOrigin(req('GET', { origin: 'https://evil.test', host: 'app.test' }))).toBe(true));
  it('lets a same-origin write through', () => expect(isSameOrigin(req('POST', { origin: 'https://app.test', host: 'app.test' }))).toBe(true));
  it('blocks a cross-site write', () => expect(isSameOrigin(req('POST', { origin: 'https://evil.test', host: 'app.test' }))).toBe(false));
  it('blocks a malformed origin', () => expect(isSameOrigin(req('DELETE', { origin: 'not a url', host: 'app.test' }))).toBe(false));
  it('allows a write with no origin header (non-browser client)', () => expect(isSameOrigin(req('PATCH', { host: 'app.test' }))).toBe(true));
  it('honours the forwarded host behind a proxy', () => expect(isSameOrigin(req('POST', { origin: 'https://syssim.dev', host: 'internal:3000', 'x-forwarded-host': 'syssim.dev' }))).toBe(true));
  it('honours an explicit allow list', () => expect(isSameOrigin(req('POST', { origin: 'https://www.syssim.dev', host: 'syssim.dev' }), ['https://www.syssim.dev'])).toBe(true));
  it('does not match a look-alike host', () => expect(isSameOrigin(req('POST', { origin: 'https://app.test.evil.test', host: 'app.test' }))).toBe(false));
});
