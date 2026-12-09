import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// Every test pins or installs the browser clock: nothing here depends on the real date.

function collectErrors(page: Page, errors: string[]) {
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
}

test('two tabs: each shows what the other saved, nothing is overwritten', async ({
  page,
  context
}) => {
  await page.clock.setFixedTime(new Date('2026-12-10T06:30:00+08:00'));
  await page.goto('./');
  const second = await context.newPage();
  const errors: string[] = [];
  collectErrors(second, errors);
  await second.clock.setFixedTime(new Date('2026-12-10T06:30:00+08:00'));
  await second.goto('./');
  await expect(second.getByTestId('trip-status')).toHaveText('Not started');

  await page.getByTestId('start').click();
  await page.getByRole('button', { name: 'Boarded: Aiman (demo)' }).click();
  await expect(second.getByTestId('trip-status')).toHaveText('Running');
  await expect(second.getByTestId('storage-notice')).toHaveText(
    'Updated with changes saved in another tab.'
  );
  await second.getByRole('button', { name: 'Absent: Bala (demo)' }).click();
  await expect(page.getByTestId('count-absent')).toHaveText('1');
  await expect(page.getByTestId('count-boarded')).toHaveText('1');

  await page.reload();
  await expect(page.getByTestId('count-boarded')).toHaveText('1');
  await expect(page.getByTestId('count-absent')).toHaveText('1');
  expect(errors).toEqual([]);
  await second.close();
});

for (const [lang, text] of [
  ['ms', 'Dikemas kini dengan perubahan yang disimpan dalam tab lain.'],
  ['zh', '已更新为另一个标签页中保存的更改。']
] as const) {
  test(`two tabs in ${lang}: notice text, axe clean, no overflow at 320 px`, async ({
    page,
    context
  }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.clock.setFixedTime(new Date('2026-12-10T06:30:00+08:00'));
    await page.goto('./');
    await page.getByTestId(`lang-${lang}`).click();
    const other = await context.newPage();
    await other.clock.setFixedTime(new Date('2026-12-10T06:30:00+08:00'));
    await other.goto('./');
    await other.getByTestId('start').click();
    await expect(page.getByTestId('storage-notice')).toHaveText(text);
    const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await other.close();
  });
}

test('today moves on at midnight while the app stays open', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-10T23:59:00+08:00') });
  await page.goto('./');
  await expect(page.getByTestId('trip-date')).toHaveAttribute('datetime', '2026-12-10');
  await page.clock.fastForward('02:00');
  await expect(page.getByTestId('trip-date')).toHaveAttribute('datetime', '2026-12-11');
  await expect(page.getByTestId('trip-date')).toHaveText('Friday, 11 December 2026');
  await expect(page.getByTestId('trip-today')).toBeVisible();
  await page.getByTestId('tab-parent').click();
  await expect(page.getByTestId('parent-trip-date')).toHaveAttribute('datetime', '2026-12-11');
});

test('a running trip stays on its day at midnight; the next trip defaults to the new day', async ({
  page
}) => {
  await page.clock.install({ time: new Date('2026-12-10T23:58:00+08:00') });
  await page.goto('./');
  await page.getByTestId('start').click();
  await page.clock.fastForward('03:00');
  await expect(page.getByTestId('trip-today')).toHaveCount(0);
  await expect(page.getByTestId('trip-date')).toHaveAttribute('datetime', '2026-12-10');
  await page.getByTestId('end').click();
  await expect(page.getByTestId('next-date')).toHaveValue('2026-12-11');
});
