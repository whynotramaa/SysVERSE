import { test, expect } from '@playwright/test';

const admin = process.env.ADMIN_EMAILS?.split(',')[0]?.trim();

async function signInAs(browser: import('@playwright/test').Browser, email: string) {
  const ctx = await browser.newContext();
  const { devCode } = await (await ctx.request.post('/api/auth/code', { data: { email } })).json();
  expect((await ctx.request.post('/api/auth/verify', { data: { email, code: devCode } })).status()).toBe(200);
  return ctx;
}

test.skip(!admin, 'set ADMIN_EMAILS to run the admin checks');

test('non-admins are refused, admins can grant Pro by hand', async ({ browser }) => {
  const target = `grant${Date.now()}@example.test`;
  const tctx = await signInAs(browser, target);
  expect((await tctx.request.get('/api/admin/users')).status()).toBe(403);
  expect((await tctx.request.patch('/api/admin/users', { data: { userId: 'x', planId: 'pro' } })).status()).toBe(403);

  const actx = await signInAs(browser, admin!);
  const found = await (await actx.request.get(`/api/admin/users?q=${encodeURIComponent(target)}`)).json();
  expect(found).toHaveLength(1);
  expect(found[0].planId).toBe('free');
  expect((await actx.request.patch('/api/admin/users', { data: { userId: found[0].id, planId: 'pro' } })).status()).toBe(200);
  const after = await (await actx.request.get(`/api/admin/users?q=${encodeURIComponent(target)}`)).json();
  expect(after[0].planId).toBe('pro');
  await tctx.close();
  await actx.close();
});
