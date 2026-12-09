import { expect, test } from './fixtures';

test('operator setup: stops in driving order and children persist and feed the next trip', async ({
  page,
  consoleErrors
}) => {
  expect(consoleErrors).toEqual([]);
  await page.goto('./');
  await page.getByTestId('tab-setup').click();
  await expect(page.getByRole('heading', { name: 'Operator setup' })).toBeVisible();

  await page.getByLabel('New stop name').fill('Padang Contoh');
  await page.getByTestId('add-stop').click();
  await page.getByRole('button', { name: 'Move Padang Contoh earlier' }).click();
  await expect(page.locator('li.stop .stop__name')).toHaveText([
    '1. Taman Contoh',
    '2. Flat Sri Contoh',
    '3. Padang Contoh',
    '4. Kampung Contoh'
  ]);

  await page.getByLabel('Child name (made up)').fill('Devi (demo)');
  await page.getByLabel('Stop', { exact: true }).selectOption({ label: 'Padang Contoh' });
  await page.getByTestId('add-child').click();

  await page.getByLabel('New stop name').fill('padang contoh');
  await page.getByTestId('add-stop').click();
  await expect(page.getByTestId('setup-message')).toContainText('already a stop');

  await page.reload();
  await page.getByTestId('tab-setup').click();
  await expect(page.locator('.child__name')).toContainText(['Devi (demo)']);

  await page.getByTestId('tab-driver').click();
  await page.getByTestId('start').click();
  await page.getByTestId('end').click();
  await page.getByTestId('next-plan').click();
  await expect(page.locator('ol.stops > li.stop > .stop__name')).toHaveText([
    'Taman Contoh',
    'Flat Sri Contoh',
    'Padang Contoh',
    'Kampung Contoh'
  ]);
  await expect(page.locator('.child__name', { hasText: 'Devi (demo)' })).toBeVisible();
});
