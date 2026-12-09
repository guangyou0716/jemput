import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

// Every test pins the browser clock: nothing here depends on the real date.

async function pastTrip(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-10T06:30:00+08:00'));
  await page.goto('./');
  await page.getByTestId('start').click();
  await page.getByRole('button', { name: 'Boarded: Aiman (demo)' }).click();
  await page.getByRole('button', { name: 'Dropped off: Aiman (demo)' }).click();
  await page.getByRole('button', { name: 'Absent: Bala (demo)' }).click();
  await page.getByTestId('end').click();
  await page.getByTestId('next-plan').click();
  await expect(page.getByTestId('history-item')).toHaveCount(1);
  await page.getByTestId('history-item').locator('summary').click();
}

test('a past trip downloads as CSV (UTF-8 with BOM, one row per child)', async ({ page }) => {
  await pastTrip(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('button', { name: 'Download CSV: Thursday, 10 December 2026, Van 1 · morning' })
      .click()
  ]);
  expect(download.suggestedFilename()).toBe('jemput-2026-12-10-demo-route-0630.csv');
  const text = fs.readFileSync((await download.path())!, 'utf8');
  expect(text.startsWith('\uFEFF')).toBe(true);
  const lines = text.slice(1).split('\r\n');
  expect(lines[0]).toBe('Route,Van 1 · morning');
  expect(lines[8]).toBe(
    'Child,Stop,Final state,Boarded at,Dropped off at,Marked absent at,Not riding (parent) at'
  );
  expect(lines[9]).toBe('Aiman (demo),Taman Contoh,Dropped off,06:30,06:30,,');
  expect(lines[11]).toBe('Bala (demo),Flat Sri Contoh,Absent,,,06:30,');
});

test('CSV in 中文 has Chinese headers', async ({ page }) => {
  await pastTrip(page);
  await page.getByTestId('lang-zh').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('history-csv').click()
  ]);
  const text = fs.readFileSync((await download.path())!, 'utf8');
  expect(text).toContain('孩子,站点,最终状态,上车时间,下车时间,标记缺席时间,不乘车（家长）时间');
  expect(text).toContain('Aiman (demo),Taman Contoh,已下车');
});

test('Print shows only that past trip on paper, then the page is back to normal', async ({
  page
}) => {
  await pastTrip(page);
  await page.evaluate(() => {
    (window as unknown as { printed: string[] }).printed = [];
    window.print = () => {
      (window as unknown as { printed: string[] }).printed.push(document.documentElement.className);
    };
  });
  await page.getByTestId('history-print').click();
  const printed = await page.evaluate(() => (window as unknown as { printed: string[] }).printed);
  expect(printed).toEqual(['printing-trip']);
  // Removed once printing is over (afterprint).
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.locator('html')).not.toHaveClass(/printing-trip/);
  await expect(page.getByTestId('history-item')).not.toHaveAttribute('data-print-target', 'true');
  // Where afterprint does not come, the next tap ends it.
  await page.getByTestId('history-print').click();
  await expect(page.locator('html')).toHaveClass(/printing-trip/);
  await page.getByRole('heading', { name: 'Past trips' }).click();
  await expect(page.locator('html')).not.toHaveClass(/printing-trip/);

  // What paper shows while printing: only the trip (route, counts, children), no buttons.
  await page.evaluate(() => document.documentElement.classList.add('printing-trip'));
  await page
    .getByTestId('history-item')
    .evaluate((el) => el.setAttribute('data-print-target', 'true'));
  await expect(page.getByTestId('history-print-head')).toBeHidden();
  await page.emulateMedia({ media: 'print' });
  // The app name heads the printout, so a sheet on its own says where it came from.
  await expect(page.getByTestId('history-print-head')).toBeVisible();
  await expect(page.getByTestId('history-print-head')).toHaveText('jemput · school van roll call');
  await expect(page.getByTestId('history-child-state').first()).toBeVisible();
  await expect(page.getByTestId('history-counts')).toBeVisible();
  await expect(page.getByTestId('start')).toBeHidden();
  await expect(page.getByTestId('tab-driver')).toBeHidden();
  await expect(page.getByTestId('history-print')).toBeHidden();

  // The hidden rest of the page does not add blank pages: a short trip is one A4 page.
  // (page.pdf uses print media unless screen media is emulated, so this runs before switching back.)
  const pdf = await page.pdf({ format: 'A4' });
  const pages = pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? [];
  expect(pages).toHaveLength(1);
  await page.emulateMedia({ media: 'screen' });
});
