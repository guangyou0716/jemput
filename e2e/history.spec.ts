import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// Every test pins the browser clock: nothing here depends on the real date.

async function noViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const summary = results.violations.map(
    (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join('; ')})`
  );
  expect(summary, `axe violations on ${label}`).toEqual([]);
}

async function noOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow, `horizontal overflow on ${label}`).toBeLessThanOrEqual(0);
}

/** Runs today's demo trip, ends it and plans the next one, so the ended trip moves to history. */
async function runEndAndPlanNext(page: Page) {
  await page.getByTestId('start').click();
  await page.getByRole('button', { name: 'Boarded: Aiman (demo)' }).click();
  await page.getByRole('button', { name: 'Dropped off: Aiman (demo)' }).click();
  await page.getByRole('button', { name: 'Absent: Bala (demo)' }).click();
  await page.getByTestId('end').click();
  await expect(page.getByTestId('history-empty')).toBeVisible();
  await page.getByTestId('next-plan').click();
  await expect(page.getByTestId('trip-status')).toHaveText('Not started');
}

test('an ended trip is kept as a past trip, read only, after a reload', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T06:30:00+08:00'));
  await page.goto('./');
  await runEndAndPlanNext(page);
  const item = page.getByTestId('history-item');
  await expect(item).toHaveCount(1);
  await expect(item.getByTestId('history-date')).toHaveText('Thursday, 10 December 2026');
  await expect(item.getByTestId('history-counts')).toHaveText(
    'Dropped off 1 · Absent 1 · Not riding 0'
  );

  await page.reload();
  await expect(page.getByTestId('history-item')).toHaveCount(1);
  await page.getByTestId('history-item').locator('summary').click();
  await expect(page.getByTestId('history-times')).toHaveText('Started 06:30 · ended 06:30');
  await expect(page.getByTestId('history-child-state')).toHaveText([
    'Dropped off',
    'Not marked',
    'Absent',
    'Not marked',
    'Not marked'
  ]);
  // Read only: the only buttons export or print the past trip.
  await expect(page.getByTestId('history').getByRole('button')).toHaveText([
    'Download CSV',
    'Print'
  ]);
  await noViolations(page, 'driver with an open past trip');
  await noOverflow(page, 'driver with an open past trip');

  await page.getByTestId('tab-parent').click();
  await expect(page.getByTestId('history-item')).toHaveCount(1);
  await page.getByTestId('tab-setup').click();
  await expect(page.getByTestId('history')).toHaveCount(0);
});

for (const [lang, title, counts] of [
  ['ms', 'Perjalanan lepas', 'Diturunkan 1 · Tidak hadir 1 · Tidak naik 0'],
  ['zh', '过往行程', '已下车 1 · 缺席 1 · 不乘车 0']
] as const) {
  test(`past trips in ${lang}: words, axe clean, no overflow at 320 px`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.clock.setFixedTime(new Date('2026-12-10T06:30:00+08:00'));
    await page.goto('./');
    await runEndAndPlanNext(page);
    await page.getByTestId(`lang-${lang}`).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expect(page.getByTestId('history-counts')).toHaveText(counts);
    await page.getByTestId('history-item').locator('summary').click();
    await noViolations(page, `past trips ${lang}`);
    await noOverflow(page, `past trips ${lang}`);
  });
}

test('data saved by the previous version (format 2) loads and gains a history', async ({
  page
}) => {
  await page.clock.setFixedTime(new Date('2026-12-10T07:00:00+08:00'));
  await page.goto('./');
  await expect(page.getByTestId('trip-status')).toHaveText('Not started');
  // Write what increment 7 stored: an ended trip, schemaVersion 2, no history.
  await page.evaluate(async () => {
    const trip = {
      id: 'trip-demo-route-2026-12-09',
      routeId: 'demo-route',
      routeName: 'Van 1 · morning',
      direction: 'to_school',
      date: '2026-12-09',
      status: 'ended',
      roster: [{ childId: 'c1', name: 'Aiman (demo)', stopId: 's1', stopIndex: 0 }],
      events: [
        { seq: 1, childId: 'c1', kind: 'boarded', at: '2026-12-09T06:35:00+08:00' },
        { seq: 2, childId: 'c1', kind: 'dropped_off', at: '2026-12-09T07:05:00+08:00' }
      ],
      startedAt: '2026-12-09T06:30:00+08:00',
      endedAt: '2026-12-09T07:10:00+08:00'
    };
    const setup = {
      routes: [
        {
          id: 'demo-route',
          name: 'Van 1 · morning',
          direction: 'to_school',
          stops: [{ id: 's1', name: 'Taman Contoh' }]
        }
      ],
      children: [
        { id: 'c1', name: 'Aiman (demo)', routeId: 'demo-route', stopId: 's1', active: true }
      ]
    };
    const raw = JSON.stringify({ schemaVersion: 2, data: { setup, trip } });
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('jemput', 1);
      req.onsuccess = () => {
        const tx = req.result.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(raw, 'snapshot');
        tx.oncomplete = () => {
          req.result.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  });
  await page.reload();
  await expect(page.getByTestId('trip-status')).toHaveText('Ended');
  await expect(page.getByTestId('storage-notice')).toHaveCount(0);
  await expect(page.getByTestId('history-empty')).toBeVisible();
  await page.getByTestId('next-plan').click();
  await expect(page.getByTestId('history-item')).toHaveCount(1);
  await expect(page.getByTestId('history-date')).toHaveAttribute('datetime', '2026-12-09');
  await page.reload();
  await expect(page.getByTestId('history-item')).toHaveCount(1);
  await expect(page.getByTestId('trip-date')).toHaveAttribute('datetime', '2026-12-10');
});
