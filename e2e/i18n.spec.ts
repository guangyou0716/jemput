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

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow, `horizontal overflow on ${label}`).toBeLessThanOrEqual(0);
}

test('switch to BM: screens, <html lang> and the choice survives a reload', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByTestId('lang-ms').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ms');
  await expect(page).toHaveTitle('jemput · semakan kehadiran van sekolah');
  await expect(page.getByTestId('tab-driver')).toHaveText('Pemandu');
  await expect(page.getByTestId('trip-status')).toHaveText('Belum bermula');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ms');
  await expect(page.getByTestId('lang-ms')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('tab-setup')).toHaveText('Tetapan pengendali');
});

test('中文: the end-of-trip safety check speaks Chinese', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('lang-zh').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hans');
  await page.getByTestId('start').click();
  await page.getByRole('button', { name: '已上车：Aiman (demo)' }).click();
  await page.getByRole('button', { name: '已上车：Bala (demo)' }).click();
  await page.getByTestId('end').click();
  await expect(page.getByTestId('on-board-warning')).toContainText('暂时不能结束行程。');
  await expect(page.getByTestId('sr-announce')).toHaveText(
    '不能结束行程：仍有 2 个孩子在车上（Aiman (demo)、Bala (demo)）。请检查车内。'
  );
  await expect(page.getByTestId('trip-status')).toHaveText('进行中');
});

for (const lang of ['ms', 'zh'] as const) {
  test(`axe WCAG 2.2 AA + no overflow in ${lang}: driver, parent, setup`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T06:10:00+08:00'));
    await page.goto('./');
    await page.getByTestId(`lang-${lang}`).click();
    await expectNoViolations(page, `${lang} driver`);
    await page.getByTestId('start').click();
    await page.locator('.child__actions .btn--primary').first().click();
    await page.getByTestId('end').click();
    await expectNoViolations(page, `${lang} driver end refused`);
    await expectNoHorizontalOverflow(page, `${lang} driver`);
    await page.getByTestId('tab-parent').click();
    await page.locator('.parent .child .btn').nth(2).click();
    await expect(page.getByTestId('parent-message')).toBeVisible();
    await expectNoViolations(page, `${lang} parent`);
    await expectNoHorizontalOverflow(page, `${lang} parent`);
    await page.getByTestId('tab-setup').click();
    await page.getByTestId('edit-route').click();
    await expectNoViolations(page, `${lang} setup editing`);
    await expectNoHorizontalOverflow(page, `${lang} setup`);
  });
}

test('narrowest phone (320 px) in BM: no horizontal overflow on any screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('./');
  await page.getByTestId('lang-ms').click();
  await page.getByTestId('start').click();
  await expectNoHorizontalOverflow(page, '320 driver');
  await page.getByTestId('tab-parent').click();
  await expectNoHorizontalOverflow(page, '320 parent');
  await page.getByTestId('tab-setup').click();
  await page.getByTestId('edit-route').click();
  await expectNoHorizontalOverflow(page, '320 setup');
});

test('the installed-app name follows the language (one manifest per language)', async ({
  page,
  request
}) => {
  await page.goto('./');
  const link = page.locator('link[rel="manifest"]');
  await expect(link).toHaveAttribute('href', './manifest.webmanifest');
  const expected: [string, string, string][] = [
    ['ms', './manifest.ms.webmanifest', 'jemput · semakan kehadiran van sekolah'],
    ['zh', './manifest.zh.webmanifest', 'jemput · 校车点名'],
    ['en', './manifest.webmanifest', 'jemput · school van roll call']
  ];
  for (const [lang, href, name] of expected) {
    await page.getByTestId(`lang-${lang}`).click();
    await expect(link).toHaveAttribute('href', href);
    const res = await request.get(new URL(href, page.url()).href);
    expect(res.ok()).toBe(true);
    const manifest = (await res.json()) as { name: string; id: string; start_url: string };
    expect(manifest).toMatchObject({ name, id: './', start_url: './' });
  }
  // Chosen once, kept after a reload.
  await page.getByTestId('lang-zh').click();
  await page.reload();
  await expect(link).toHaveAttribute('href', './manifest.zh.webmanifest');
});
