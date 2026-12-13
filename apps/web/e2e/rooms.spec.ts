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

  // Pausing freezes the candidate's clock; resuming starts it again.
  await host.page.getByTestId('pause-timer').click();
  await expect(cand.page.getByTestId('countdown')).toContainText('Paused');
  const frozen = await cand.page.getByTestId('countdown').innerText();
  await cand.page.waitForTimeout(2200);
  expect(await cand.page.getByTestId('countdown').innerText()).toBe(frozen);
  await host.page.getByTestId('pause-timer').click();
  await expect(cand.page.getByTestId('countdown')).not.toContainText('Paused');

  // A run on one side replays on the other exactly once, without echoing back.
  const sent: string[] = [];
  cand.page.on('websocket', (ws) => ws.on('framesent', (f) => typeof f.payload === 'string' && f.payload.includes('sim:run') && sent.push(f.payload)));
  const hp = host.page;
  await hp.getByTestId('palette-client').click();
  await hp.getByTestId('palette-service').click();
  await expect(hp.locator('.react-flow__node')).toHaveCount(2);
  await hp.waitForTimeout(400); // let the nodes finish easing in before aiming at their handles
  const src = (await hp.locator('.react-flow__node').nth(0).locator('.react-flow__handle.source').boundingBox())!;
  const dst = (await hp.locator('.react-flow__node').nth(1).locator('.react-flow__handle.target').boundingBox())!;
  await hp.mouse.move(src.x + src.width / 2, src.y + src.height / 2);
  await hp.mouse.down();
  await hp.mouse.move(dst.x + dst.width / 2, dst.y + dst.height / 2, { steps: 15 });
  await hp.mouse.up();
  await expect(hp.locator('.react-flow__edge')).toHaveCount(1);
  await hp.getByTestId('run-button').click();
  await expect(cand.page.getByText(/Shared run from/)).toBeVisible({ timeout: 20_000 });
  await expect(cand.page.getByTestId('run-summary')).toBeVisible({ timeout: 30_000 });
  await cand.page.waitForTimeout(1500);
  expect(sent).toHaveLength(0);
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
