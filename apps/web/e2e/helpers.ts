import type { Browser, BrowserContext, Page } from '@playwright/test';

const BASE = process.env.E2E_URL ?? 'http://localhost:3000';

/** Signs in through the dev magic link, which the API returns when no RESEND_API_KEY is set. */
export async function signIn(browser: Browser, label: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const r = await ctx.request.post(`${BASE}/api/auth/magic`, { data: { email: `${label}${Date.now()}@example.test` } });
  const j = await r.json();
  if (!j.devLink) throw new Error('Sign-in needs a dev server without RESEND_API_KEY');
  const page = await ctx.newPage();
  await page.goto(j.devLink.replace(/^https?:\/\/[^/]+/, BASE), { waitUntil: 'networkidle' });
  return { ctx, page };
}
