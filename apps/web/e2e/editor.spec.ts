import { test, expect } from '@playwright/test';

test('import a Mermaid diagram, run it, grade it', async ({ page }) => {
  await page.goto('/sandbox?problem=url-shortener', { waitUntil: 'networkidle' });
  await page.getByTestId('design-menu').click();
  await page.getByText('Import JSON or Mermaid').click();
  await page.getByTestId('import-text').fill('flowchart LR\nUsers --> LB[Load balancer] --> API[Link service] --> Cache[(Redis cache)]\nAPI --> DB[(Postgres)]');
  await page.getByTestId('import-go').click();
  await page.getByTestId('run-button').click();
  await expect(page.getByTestId('run-summary')).toBeVisible({ timeout: 30_000 });
});

test('the app ships no drop shadows', async ({ page }) => {
  await page.goto('/problems', { waitUntil: 'networkidle' });
  const shadows = await page.evaluate(() => [...document.querySelectorAll('*')].map((e) => getComputedStyle(e).boxShadow).filter((s) => s !== 'none' && /\d+px \d+px [1-9]/.test(s)));
  expect(shadows).toEqual([]);
});

test('type is Matter', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Matter');
});
