import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectNoViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const summary = results.violations.map(
    (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join('; ')})`
  );
  expect(summary, `axe violations on ${label}`).toEqual([]);
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test('cancel a planned trip: parents see it, it survives a reload and becomes a past trip', async ({
  page
}) => {
  await page.clock.setFixedTime(new Date('2026-12-10T05:45:00+08:00'));
  await page.goto('./');
  await page.getByText('Cancel this trip').click();
  await expectNoViolations(page, 'driver cancel form open');
  await expectNoHorizontalOverflow(page);
  await page.getByLabel('Why it is cancelled').selectOption('vehicle');
  await page.getByTestId('cancel-confirm').click();
  await expect(page.getByTestId('trip-status')).toHaveText('Cancelled');
  await expect(page.getByTestId('message')).toHaveText(
    'Parents of this trip now see that it is cancelled.'
  );
  await expect(page.getByTestId('cancelled-detail')).toHaveText('Cancelled at 05:45: van problem.');
  await expect(page.getByTestId('start')).toHaveCount(0);
  await expect(page.getByTestId('delay-panel')).toHaveCount(0);
  await expectNoViolations(page, 'driver trip cancelled');
  await expectNoHorizontalOverflow(page);

  await page.getByTestId('tab-parent').click();
  await expect(page.getByTestId('parent-cancelled')).toHaveText(
    'The driver cancelled this trip at 05:45 (van problem). The van is not coming.'
  );
  await expect(page.getByRole('button', { name: /^Not riding today/ })).toHaveCount(0);
  await expectNoViolations(page, 'parent trip cancelled');

  await page.reload();
  await expect(page.getByTestId('trip-status')).toHaveText('Cancelled');
  await page.getByTestId('next-plan').click();
  await expect(page.getByTestId('trip-status')).toHaveText('Not started');
  const item = page.getByTestId('history-item');
  await expect(item).toHaveCount(1);
  await item.locator('summary').click();
  await expect(item.getByTestId('history-cancelled')).toHaveText('Cancelled at 05:45: van problem');
  await expectNoViolations(page, 'past cancelled trip');
  await expectNoHorizontalOverflow(page);
});

test('cancel in BM and 中文 at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.clock.setFixedTime(new Date('2026-12-10T05:45:00+08:00'));
  await page.goto('./');
  await page.getByTestId('lang-ms').click();
  await page.getByText('Batalkan perjalanan ini').click();
  await expectNoHorizontalOverflow(page);
  await page.getByTestId('cancel-confirm').click();
  await expect(page.getByTestId('trip-status')).toHaveText('Dibatalkan');
  await expectNoHorizontalOverflow(page);
  await page.getByTestId('lang-zh').click();
  await page.getByTestId('tab-parent').click();
  await expect(page.getByTestId('parent-cancelled')).toHaveText(
    '司机已于05:45取消此行程（学校放假或停课）。校车不会来。'
  );
  await expectNoViolations(page, 'parent trip cancelled (zh, 320 px)');
  await expectNoHorizontalOverflow(page);
});
