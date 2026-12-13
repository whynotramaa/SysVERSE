import { test, expect } from '@playwright/test';

const email = () => `otp${Date.now()}${Math.floor(Math.random() * 1e4)}@example.test`;

test('sign in with an emailed code through the form', async ({ page }) => {
  await page.goto('/login?next=/rooms', { waitUntil: 'networkidle' });
  await page.getByTestId('login-email').fill(email());
  await page.getByTestId('login-send').click();
  const code = await page.getByTestId('dev-code').innerText();
  await page.getByTestId('login-code').fill(code);
  await page.waitForURL('**/rooms');
  await expect(page.getByRole('heading', { name: 'Rooms', exact: true })).toBeVisible();
});

test('a wrong code is refused, and five wrong guesses burn the code', async ({ request }) => {
  const e = email();
  const { devCode } = await (await request.post('/api/auth/code', { data: { email: e } })).json();
  const wrong = devCode === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) expect((await request.post('/api/auth/verify', { data: { email: e, code: wrong } })).status()).toBe(401);
  // Even the right code no longer works after five misses.
  expect((await request.post('/api/auth/verify', { data: { email: e, code: devCode } })).status()).toBe(401);
});

test('a code works once', async ({ request }) => {
  const e = email();
  const { devCode } = await (await request.post('/api/auth/code', { data: { email: e } })).json();
  expect((await request.post('/api/auth/verify', { data: { email: e, code: devCode } })).status()).toBe(200);
  expect((await request.post('/api/auth/verify', { data: { email: e, code: devCode } })).status()).toBe(401);
});

test('the old OAuth and magic link endpoints are gone', async ({ request }) => {
  for (const p of ['/api/auth/oauth/github', '/api/auth/magic', '/auth/verify?token=x']) expect((await request.get(p, { maxRedirects: 0 })).status()).toBe(404);
});
