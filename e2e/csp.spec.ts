import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures';

/** The CSP the demo is served with (public/_headers), applied here with page routing. */
const CSP = /Content-Security-Policy: (.+)/.exec(readFileSync('public/_headers', 'utf8'))?.[1];

test('the app runs under the demo Content-Security-Policy without violations', async ({
  page,
  consoleErrors
}) => {
  expect(CSP, 'CSP line in public/_headers').toBeTruthy();
  expect(CSP).not.toContain('unsafe-inline');
  // Serve every same-origin response with the CSP header added (as Cloudflare does from _headers).
  await page.route('**/*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': CSP! }
    });
  });
  const violations: string[] = [];
  await page.exposeFunction('reportCsp', (v: string) => violations.push(v));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) =>
      (window as unknown as { reportCsp: (v: string) => void }).reportCsp(
        `${e.violatedDirective} ${e.blockedURI}`
      )
    );
  });
  await page.goto('./');
  await page.getByTestId('lang-zh').click();
  await page.getByTestId('start').click();
  await page.locator('.child__actions .btn--primary').first().click();
  await page.getByTestId('end').click();
  await page.getByTestId('tab-parent').click();
  await page.getByTestId('tab-setup').click();
  await page.getByTestId('edit-route').click();
  await expect(page.getByTestId('route-detail')).toBeVisible();
  expect(await page.locator('script:not([src])').count(), 'inline scripts').toBe(0);
  expect(await page.locator('[style]').count(), 'inline style attributes').toBe(0);
  expect(violations).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
