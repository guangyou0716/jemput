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

test('delay notice: driver sends it, parent sees it with the expected departure, it survives a reload', async ({
  page
}) => {
  await page.clock.setFixedTime(new Date('2026-12-10T06:12:00+08:00'));
  await page.goto('./');
  await page.getByText('Tell parents about a delay').click();
  await page.getByLabel('How late').selectOption('20');
  await page.getByTestId('delay-reason').selectOption('weather');
  await page.getByTestId('delay-send').click();
  await expect(page.getByTestId('message')).toHaveText(
    'Parents of this trip now see: about 20 min late (weather).'
  );
  await expect(page.getByTestId('delay-current')).toHaveText(
    'Delay notice in force: about 20 min late (weather), sent 06:12.'
  );
  await expectNoViolations(page, 'driver with a delay in force');
  await expectNoHorizontalOverflow(page);

  await page.getByTestId('tab-parent').click();
  await expect(page.getByTestId('parent-delay')).toContainText(
    'The van is running about 20 min late (weather). Sent by the driver at 06:12.'
  );
  await expect(page.getByTestId('parent-delay-expected')).toHaveText(
    'Expected departure about 06:50 (scheduled 06:30).'
  );
  await expectNoViolations(page, 'parent with a delay');
  await expectNoHorizontalOverflow(page);

  await page.reload();
  await page.getByTestId('tab-parent').click();
  await expect(page.getByTestId('parent-delay-expected')).toHaveText(
    'Expected departure about 06:50 (scheduled 06:30).'
  );

  await page.getByTestId('tab-driver').click();
  await page.getByTestId('delay-clear').click();
  await expect(page.getByTestId('message')).toHaveText(
    'Parents now see that the van is back on schedule.'
  );
  await page.getByTestId('tab-parent').click();
  await expect(page.getByTestId('parent-delay')).toHaveText(
    'The driver says the van is back on schedule (sent 06:12).'
  );
  await expectNoViolations(page, 'parent back on schedule');
});

test('delay notice in BM and 中文', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T06:12:00+08:00'));
  await page.goto('./');
  await page.getByTestId('lang-ms').click();
  await page.getByText('Beritahu ibu bapa tentang kelewatan').click();
  await page.getByTestId('delay-send').click();
  await expect(page.getByTestId('delay-current')).toHaveText(
    'Notis lewat berkuat kuasa: lewat kira-kira 15 minit (kesesakan lalu lintas), dihantar 06:12.'
  );
  await page.getByTestId('lang-zh').click();
  await page.getByTestId('tab-parent').click();
  await expect(page.getByTestId('parent-delay')).toContainText(
    '校车延误约 15 分钟（交通拥堵）。司机于 06:12 发送。'
  );
  await expect(page.getByTestId('parent-delay-expected')).toHaveText(
    '预计约 06:45 出发（原定 06:30）。'
  );
  await expectNoHorizontalOverflow(page);
});
