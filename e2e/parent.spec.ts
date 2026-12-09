import { expect, test } from './fixtures';

test("parent: before the cut-off the driver sees 'Not riding (parent)'", async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T05:30:00+08:00'));
  await page.goto('./');
  await page.getByTestId('tab-parent').click();
  await expect(page.getByTestId('cutoff-info')).toContainText('cut-off 06:00');
  await page.getByRole('button', { name: 'Not riding today: Aiman (demo)' }).click();
  await expect(page.getByTestId('parent-message')).toContainText(
    'The driver will see "Not riding"'
  );

  await page.getByTestId('tab-driver').click();
  const aiman = page.locator('li.child', { hasText: 'Aiman (demo)' });
  await expect(aiman.locator('.child__state')).toHaveText('Not riding (parent)');

  await page.reload();
  const aimanAgain = page.locator('li.child', { hasText: 'Aiman (demo)' });
  await expect(aimanAgain.locator('.child__state')).toHaveText('Not riding (parent)');
});

test('parent: after the cut-off the driver gets a notice and the list is not changed', async ({
  page
}) => {
  await page.clock.setFixedTime(new Date('2026-12-10T06:10:00+08:00'));
  await page.goto('./');
  await page.getByTestId('tab-parent').click();
  await page.getByRole('button', { name: 'Not riding today: Bala (demo)' }).click();
  await expect(page.getByTestId('parent-message')).toContainText('cut-off has passed');

  await page.getByTestId('tab-driver').click();
  await expect(page.getByTestId('late-notices')).toContainText(
    'Bala (demo): parent says not riding today (sent 06:10)'
  );
  const bala = page.locator('li.child', { hasText: 'Bala (demo)' });
  await expect(bala.locator('.child__state')).toHaveText('Expected');
});

test('operator: route schedule (departure and cut-off) is saved', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('tab-setup').click();
  await expect(page.getByTestId('route-schedule')).toContainText('Departs 06:30');
  await page.getByTestId('edit-route').click();
  await page.getByLabel('Scheduled departure (Malaysia time)').fill('07:00');
  await page.getByLabel('Parent "not riding" cut-off (minutes before departure)').fill('45');
  await page.getByTestId('save-route').click();
  await expect(page.getByTestId('route-schedule')).toContainText(
    'Departs 07:00 · parent cut-off 45 min before'
  );
  await page.reload();
  await page.getByTestId('tab-setup').click();
  await expect(page.getByTestId('route-schedule')).toContainText('Departs 07:00');
});
