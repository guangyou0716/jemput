import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const at = (hhmm: string) => new Date(`2026-12-10T${hhmm}:00+08:00`);

/** Drives a trip with the clock pinned to each step's time. */
async function rideTrip(page: Page) {
  await page.clock.setFixedTime(at('06:20'));
  await page.goto('./');
  await page.clock.setFixedTime(at('06:30'));
  await page.getByTestId('start').click();
  await page.clock.setFixedTime(at('06:34'));
  await page.getByRole('button', { name: 'Boarded: Aiman (demo)' }).click();
  await page.clock.setFixedTime(at('06:38'));
  await page.getByRole('button', { name: 'Absent: Bala (demo)' }).click();
  await page.clock.setFixedTime(at('07:05'));
  await page.getByRole('button', { name: 'Dropped off: Aiman (demo)' }).click();
  await page.clock.setFixedTime(at('07:12'));
  await page.getByTestId('end').click();
  await expect(page.getByTestId('ended')).toBeVisible();
}

const timeline = (page: Page, id: string) =>
  page.getByTestId(`parent-child-${id}`).getByTestId('parent-timeline').locator('li');

test('parent timeline: boarded, dropped-off and absent times, kept after a reload', async ({
  page
}) => {
  await rideTrip(page);
  await page.getByTestId('tab-parent').click();
  await expect(timeline(page, 'c1')).toHaveText([
    /06:30\s*Trip started/,
    /06:34\s*Boarded the van/,
    /07:05\s*Dropped off/,
    /07:12\s*Trip ended/
  ]);
  await expect(timeline(page, 'c3')).toHaveText([
    /06:30\s*Trip started/,
    /06:38\s*Marked absent by the driver/,
    /07:12\s*Trip ended/
  ]);
  await expect(page.getByRole('list', { name: 'What happened: Aiman (demo)' })).toBeVisible();
  await page.reload();
  await page.getByTestId('tab-parent').click();
  await expect(timeline(page, 'c1')).toHaveCount(4);
});

for (const [lang, started, absent] of [
  ['ms', 'Perjalanan bermula', 'Ditanda tidak hadir oleh pemandu'],
  ['zh', '行程开始', '司机标记为缺席']
] as const) {
  test(`parent timeline in ${lang}: words, axe clean, no overflow at 320 px`, async ({ page }) => {
    await rideTrip(page);
    await page.getByTestId(`lang-${lang}`).click();
    await page.getByTestId('tab-parent').click();
    await expect(timeline(page, 'c3').first()).toContainText(started);
    await expect(timeline(page, 'c3').nth(1)).toContainText(absent);
    const axe = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
    await page.setViewportSize({ width: 320, height: 700 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
