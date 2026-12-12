import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

test('interview room: join by code, shared timer, injected failure reaches the candidate', async ({ browser }) => {
  const host = await signIn(browser, 'host');
  const cand = await signIn(browser, 'cand');

  await host.page.goto('/rooms', { waitUntil: 'networkidle' });
  await host.page.getByTestId('room-title').fill('E2E interview');
  await host.page.getByTestId('room-problem').selectOption('url-shortener');
  await host.page.getByTestId('create-room').click();
  await host.page.waitForURL(/\/rooms\/[0-9a-f-]+$/);
  await expect(host.page.getByTestId('room-panel')).toBeVisible({ timeout: 30_000 });
  const code = (await host.page.getByTestId('invite-code').innerText()).trim();

  await cand.page.goto('/rooms', { waitUntil: 'networkidle' });
  await cand.page.getByTestId('join-code').fill(code);
  await cand.page.getByTestId('join-room').click();
  await cand.page.waitForURL(/\/rooms\/[0-9a-f-]+$/);
  await expect(cand.page.getByTestId('room-panel')).toBeVisible({ timeout: 30_000 });

  await host.page.getByTestId('start-timer').click();
  await expect(cand.page.getByTestId('countdown')).toBeVisible();

  await host.page.getByTestId('chaos-inject').click();
  await expect(cand.page.getByText('Failures in play')).toBeVisible();

  // Candidates must not get the interviewer's controls.
  await expect(cand.page.getByTestId('chaos')).toHaveCount(0);
  await host.ctx.close();
  await cand.ctx.close();
});

test('competition: only the host gets the console, the code joins a team', async ({ browser }) => {
  const host = await signIn(browser, 'chost');
  const team = await signIn(browser, 'team');
  await host.page.goto('/rooms', { waitUntil: 'networkidle' });
  await host.page.getByTestId('room-type-competition').click();
  await host.page.getByTestId('room-problem').selectOption('url-shortener');
  await host.page.getByTestId('create-room').click();
  await host.page.waitForURL(/\/rooms\/[0-9a-f-]+$/);
  await expect(host.page.getByTestId('host-console')).toBeVisible({ timeout: 30_000 });
  const code = (await host.page.getByTestId('invite-code').innerText()).replace(/Join code/i, '').trim();

  await team.page.goto('/rooms', { waitUntil: 'networkidle' });
  await team.page.getByTestId('join-code').fill(code);
  await team.page.getByTestId('join-room').click();
  await team.page.waitForURL(/\/rooms\/[0-9a-f-]+$/);
  await expect(team.page.getByTestId('room-panel')).toBeVisible({ timeout: 30_000 });
  await expect(team.page.getByTestId('host-console')).toHaveCount(0);
  await host.ctx.close();
  await team.ctx.close();
});

test('interview replay rebuilds the design from the recorded ops', async ({ browser }) => {
  const host = await signIn(browser, 'rhost');
  await host.page.goto('/rooms', { waitUntil: 'networkidle' });
  await host.page.getByTestId('room-title').fill('Replay me');
  await host.page.getByTestId('create-room').click();
  await host.page.waitForURL(/\/rooms\/[0-9a-f-]+$/);
  await expect(host.page.getByTestId('room-panel')).toBeVisible({ timeout: 30_000 });
  await host.page.getByTestId('start-timer').click();
  await host.page.getByTestId('palette-client').click();
  await host.page.waitForTimeout(2500); // the collab server persists ops on a short debounce
  const id = host.page.url().split('/').pop()!;
  await host.page.goto(`/rooms/${id}/replay`, { waitUntil: 'networkidle' });
  const range = host.page.getByTestId('replay-range');
  await expect(range).toBeVisible({ timeout: 20_000 });
  expect(Number(await range.getAttribute('max'))).toBeGreaterThan(0);
  await host.ctx.close();
});
