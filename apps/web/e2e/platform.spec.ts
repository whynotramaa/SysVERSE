import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

test('a missing page is a real 404 with a way out', async ({ page }) => {
  const r = await page.goto('/this-page-does-not-exist');
  expect(r?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'That page does not exist' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse problems' })).toBeVisible();
});

test('health check reports the database', async ({ request }) => {
  const r = await request.get('/api/healthz');
  expect(r.status()).toBe(200);
  expect(await r.json()).toMatchObject({ ok: true, db: 'up' });
});

test('a cross-site write is refused, a same-site one is not', async ({ request, baseURL }) => {
  const body = { email: 'origin-check@example.com' };
  const bad = await request.post('/api/auth/code', { data: body, headers: { origin: 'https://evil.example' } });
  expect(bad.status()).toBe(403);
  const ok = await request.post('/api/auth/code', { data: body, headers: { origin: baseURL! } });
  expect(ok.status()).toBe(200);
});

test('buttons are at least 40px tall by default and motion respects reduced-motion', async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto('/login');
  const h = await page.getByRole('button', { name: 'Email me a code' }).evaluate((e) => e.getBoundingClientRect().height);
  expect(h).toBeGreaterThanOrEqual(40);
  const dur = await page.locator('main').first().evaluate((e) => getComputedStyle(e).animationDuration);
  expect(parseFloat(dur)).toBeLessThanOrEqual(0.001);
  await ctx.close();
});

test('saving shows a success state on the button and a toast, and avatars are portraits not initials', async ({ browser }) => {
  const { ctx, page } = await signIn(browser, 'states');
  await page.goto('/settings');
  const save = page.getByRole('button', { name: 'Save profile' });
  await save.click();
  await expect(page.getByRole('button', { name: 'Saved' })).toHaveAttribute('data-state', 'success');
  await expect(page.getByText('Profile saved')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save profile' })).toBeVisible({ timeout: 5000 });
  const avatar = page.locator('header img.ss-avatar');
  await expect(avatar).toHaveAttribute('src', /^data:image\/svg\+xml,/);
  await ctx.close();
});
