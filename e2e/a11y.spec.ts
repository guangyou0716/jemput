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

test('axe WCAG 2.2 AA: driver screen (not started, running with end refused, ended)', async ({
  page
}) => {
  await page.goto('./');
  await page.getByTestId('trip-status').waitFor();
  await expectNoViolations(page, 'driver not started');
  await page.getByTestId('start').click();
  await page.getByRole('button', { name: 'Boarded: Aiman (demo)' }).click();
  await page.getByTestId('end').click();
  await expectNoViolations(page, 'driver end refused');
  await page.getByRole('button', { name: 'Dropped off: Aiman (demo)' }).click();
  await page.getByTestId('end').click();
  await expectNoViolations(page, 'driver ended');
  await expectNoHorizontalOverflow(page);
});

test('axe WCAG 2.2 AA: operator setup (view, edit forms, validation error)', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('tab-setup').click();
  await expect(page.getByRole('heading', { name: 'Operator setup' })).toBeVisible();
  await expectNoViolations(page, 'setup');
  await page.getByTestId('edit-route').click();
  await page.getByRole('button', { name: 'Rename stop Taman Contoh' }).click();
  await page.getByRole('button', { name: 'Edit child Aiman (demo)' }).click();
  await expectNoViolations(page, 'setup editing');
  await page.getByLabel('New stop name').fill('Taman Contoh');
  await page.getByTestId('add-stop').click();
  await expect(page.getByTestId('setup-message')).toHaveAttribute('role', 'alert');
  await expectNoViolations(page, 'setup validation error');
  await expectNoHorizontalOverflow(page);
});

test('axe WCAG 2.2 AA: parent screen (before and after a late notice)', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T06:10:00+08:00'));
  await page.goto('./');
  await page.getByTestId('tab-parent').click();
  await expect(page.getByRole('heading', { name: /^Parent/ })).toBeVisible();
  await expectNoViolations(page, 'parent');
  await page.getByRole('button', { name: 'Not riding today: Bala (demo)' }).click();
  await expectNoViolations(page, 'parent late notice');
  await page.getByTestId('tab-driver').click();
  await expect(page.getByTestId('late-notices')).toBeVisible();
  await expectNoViolations(page, 'driver with late notice');
  await expectNoHorizontalOverflow(page);
});
