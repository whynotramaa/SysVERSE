import type { Browser, BrowserContext, Page } from '@playwright/test';

const BASE = process.env.E2E_URL ?? 'http://localhost:3000';

/** Signs in with the email code flow. The API returns the code when no RESEND_API_KEY is set, which is how a dev server runs. */
export async function signIn(browser: Browser, label: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const email = `${label}${Date.now()}@example.test`;
  const r = await ctx.request.post(`${BASE}/api/auth/code`, { data: { email } });
  const { devCode } = await r.json();
  if (!devCode) throw new Error('Sign-in needs a dev server without RESEND_API_KEY');
  const v = await ctx.request.post(`${BASE}/api/auth/verify`, { data: { email, code: devCode } });
  if (!v.ok()) throw new Error('Code was rejected: ' + (await v.text()));
  const page = await ctx.newPage();
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  return { ctx, page };
}
