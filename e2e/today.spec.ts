import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// Every test pins the browser clock: nothing here depends on the real date.

test("opens on today's trip in Malaysia time, with the date in each language", async ({ page }) => {
  // 00:30 on Thursday 10 Dec in Malaysia (still 9 Dec in UTC).
  await page.clock.setFixedTime(new Date('2026-12-09T16:30:00Z'));
  await page.goto('./');
  const date = page.getByTestId('trip-date');
  await expect(date).toHaveAttribute('datetime', '2026-12-10');
  await expect(date).toHaveText('Thursday, 10 December 2026');
  await expect(page.getByTestId('trip-today')).toContainText('Today');
  await page.getByTestId('lang-ms').click();
  await expect(date).toHaveText('Khamis, 10 Disember 2026');
  await expect(page.getByTestId('trip-today')).toContainText('Hari ini');
  await page.getByTestId('lang-zh').click();
  await expect(date).toHaveText('2026年12月10日星期四');
  await page.getByTestId('tab-parent').click();
  await expect(page.getByTestId('parent-trip-date')).toHaveText('2026年12月10日星期四');
  await expect(page.getByTestId('parent-trip-today')).toContainText('今天');
});

test("a parent's 'not riding' before today's cut-off changes the list", async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T05:40:00+08:00'));
  await page.goto('./');
  await expect(page.getByTestId('trip-date')).toHaveAttribute('datetime', '2026-12-11');
  await page.getByTestId('tab-parent').click();
  await page.getByRole('button', { name: 'Not riding today: Siti (demo)' }).click();
  await expect(page.getByTestId('parent-message')).toContainText('noted');
  await page.getByTestId('tab-driver').click();
  await expect(page.getByTestId('count-not-riding')).toHaveText('1');
  // Something was recorded, so the trip can no longer be moved to another day.
  await expect(page.getByTestId('next-trip')).toHaveCount(0);
});

test('the driver plans the next trip: route and date, kept after a reload', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T07:00:00+08:00'));
  await page.goto('./');
  await page.getByTestId('next-trip').locator('summary').click();
  await expect(page.getByTestId('next-date')).toHaveValue('2026-12-10');
  await page.getByTestId('next-date').fill('2026-12-14');
  await page.getByTestId('next-plan').click();
  await expect(page.getByTestId('message')).toHaveText(
    'Trip planned: Van 1 · morning, Monday, 14 December 2026.'
  );
  await expect(page.getByTestId('trip-today')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('trip-date')).toHaveAttribute('datetime', '2026-12-14');

  await page.getByTestId('start').click();
  await page.getByTestId('end').click();
  await expect(page.getByTestId('next-date')).toHaveValue('2026-12-10');
  await page.getByTestId('next-plan').click();
  await expect(page.getByTestId('trip-date')).toHaveAttribute('datetime', '2026-12-10');
  await expect(page.getByTestId('trip-status')).toHaveText('Not started');
});

for (const lang of ['en', 'ms', 'zh'] as const) {
  test(`next-trip form in ${lang}: axe clean, no overflow at 320 px`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T07:00:00+08:00'));
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('./');
    await page.getByTestId(`lang-${lang}`).click();
    await page.getByTestId('next-trip').locator('summary').click();
    await expect(page.getByTestId('next-plan')).toBeVisible();
    const axe = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await page.getByTestId('start').click();
    await page.getByTestId('end').click();
    await expect(page.getByTestId('next-plan')).toBeVisible();
    const axeEnded = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(axeEnded.violations.map((v) => v.id)).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ).toBeLessThanOrEqual(0);
  });
}
