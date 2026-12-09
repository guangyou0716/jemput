import { expect, test } from './fixtures';

test('driver: roll call, end-of-trip refusal, and the trip survives a reload', async ({
  page,
  consoleErrors
}) => {
  expect(consoleErrors).toEqual([]);
  await page.goto('./');
  await expect(page.getByTestId('trip-status')).toHaveText('Not started');
  await page.getByTestId('start').click();
  await page.getByRole('button', { name: 'Boarded: Aiman (demo)' }).click();
  await page.getByRole('button', { name: 'Boarded: Bala (demo)' }).click();
  await page.getByTestId('end').click();
  await expect(page.getByTestId('on-board-warning')).toContainText('Aiman (demo)');
  await expect(page.getByTestId('trip-status')).toHaveText('Running');

  await page.reload();
  await expect(page.getByTestId('trip-status')).toHaveText('Running');
  await expect(page.getByTestId('count-boarded')).toHaveText('2');

  for (const name of ['Aiman (demo)', 'Bala (demo)']) {
    await page.getByRole('button', { name: `Dropped off: ${name}` }).click();
  }
  await page.getByTestId('end').click();
  await expect(page.getByTestId('trip-status')).toHaveText('Ended');
});

test('offline: the app shell and the saved trip load without a network', async ({
  page,
  context
}) => {
  await page.goto('./');
  await page.getByTestId('start').click();
  await page.getByRole('button', { name: 'Absent: Siti (demo)' }).click();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('trip-status')).toHaveText('Running');
  const siti = page.locator('li.child', { hasText: 'Siti (demo)' });
  await expect(siti.locator('.child__state')).toHaveText('Absent');
  await context.setOffline(false);
});

test('corrupt saved data: a notice is shown and the demo data loads', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('trip-status').waitFor();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('jemput', 1);
        req.onsuccess = () => {
          const tx = req.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').put('{broken', 'snapshot');
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      })
  );
  await page.reload();
  await expect(page.getByTestId('storage-notice')).toContainText('not valid JSON');
  await expect(page.getByTestId('trip-status')).toHaveText('Not started');
});
