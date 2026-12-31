// Exercise the local production build with synthetic responses. Never contact the upstream API.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.FOODY_BROWSER_PLAYWRIGHT_PATH || 'playwright');
const origin = 'http://127.0.0.1:19083';

async function run() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1280, height: 930 } });
    page.setDefaultTimeout(9000);
    await page.addInitScript(() => {
      localStorage.setItem('foody_backoffice_portal_session', 'fp1p.e30.fixture.00');
      localStorage.setItem('foody_admin_user', JSON.stringify({ id: 7, role: 'superadmin', full_name: 'Demo' }));
    });
    const writes = [];
    const development = 'https://dev-backoffice.foody-pos.co.il';
    const merchants = [];
    const config = {
      production: { environment: 'production', revision: 0, configured: {}, enabled: false, recurring_enabled: false },
      sandbox: { environment: 'sandbox', revision: 7, configured: { user_id: true, api_key: true, entity_id: true, checkout_contract_id: true }, enabled: true, recurring_enabled: false, requires_restaurant_selection: true, cst_test_restaurant_id: 19 },
    };
    await page.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === development) {
        // Use the same local build under the dev hostname. Block any external traffic.
        if (request.method() !== 'GET') return route.abort();
        const response = await page.request.get(origin + url.pathname + url.search, { maxRedirects: 0 });
        return route.fulfill({ response });
      }
      if (!url.pathname.startsWith('/api/v1/')) return url.origin === origin ? route.continue() : route.abort();
      if (url.pathname.endsWith('/auth/refresh')) return route.fulfill({ json: { token: 'fp1p.e30.fixture.00' } });
      if (url.pathname.endsWith('/restaurants')) return route.fulfill({ json: { restaurants: [{ id: 19, name: 'CST demo' }] } });
      if (!url.pathname.includes('/admin/foody-billing/')) return route.fulfill({ json: {} });
      const environment = url.pathname.endsWith('/production-merchant') ? 'production' : 'sandbox';
      merchants.push([url.origin, environment]);
      if (request.method() === 'PUT') {
        const data = request.postDataJSON();
        writes.push({ environment, data });
        config[environment] = { ...config[environment], enabled: data.enabled, recurring_enabled: data.recurring_enabled,
          invoice4u_enabled: data.invoice4u_enabled, revision: data.revision + 1,
          configured: { ...config[environment].configured, ...Object.fromEntries(Object.entries(data)
            .filter(([field, value]) => field !== 'environment' && typeof value === 'string').map(([field]) => [field, true])) } };
      }
      return route.fulfill({ json: config[environment] });
    });
    await page.goto(origin + '/dashboard/foody-billing');
    const key = page.getByLabel('API key', { exact: true });
    await key.waitFor();
    assert.equal(await key.getAttribute('placeholder'), 'Not configured');
    assert.equal(await page.locator('input[type=checkbox]:checked').count(), 0);
    if (process.env.FOODY_TEST_SCREENSHOT) await page.screenshot({ path: process.env.FOODY_TEST_SCREENSHOT, fullPage: true });
    await key.fill('unsaved-demo');
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
    await page.getByLabel('CST test restaurant').waitFor();
    assert.equal(await key.inputValue(), '');
    assert.equal(await key.getAttribute('placeholder'), 'Saved · enter to replace');
    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await key.waitFor();
    assert.equal(await key.getAttribute('placeholder'), 'Not configured');
    assert.equal(await page.getByLabel('CST test restaurant').count(), 0);
    await page.getByLabel('Allow owners to start paid subscriptions').check();
    await page.getByRole('button', { name: 'Save production settings' }).click();
    await page.getByText(/Complete Verifone user ID/).waitFor();
    assert.equal(writes.length, 0);
    await page.getByLabel(/Foody’s Invoice4U/).check();
    await page.getByLabel(/Enable monthly/).check();
    for (const [i, field] of (await page.locator('input[type=password]').all()).entries()) {
      await field.fill(i === 1 ? 'synthetic-api-key' : '11111111-0000-4000-8000-00000000000' + i);
    }
    await page.getByRole('button', { name: 'Save production settings' }).click();
    await page.getByText(/Production settings saved/).waitFor();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].environment, 'production');
    assert.equal(writes[0].data.environment, 'production');
    assert.ok(writes[0].data.enabled && writes[0].data.recurring_enabled && writes[0].data.invoice4u_enabled);
    assert.equal(writes[0].data.cst_test_restaurant_id, undefined);
    assert.equal(await key.inputValue(), '');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
    await page.getByRole('button', { name: 'Save sandbox settings' }).click();
    await page.getByText('Sandbox settings saved.').waitFor();
    assert.equal(writes[1].environment, 'sandbox');
    assert.equal(writes[1].data.cst_test_restaurant_id, 19);
    assert.equal(writes[1].data.api_key, undefined);
    assert.equal(writes[1].data.revision, 7);
    assert.ok(merchants.every(([url]) => url === 'https://api.foody-pos.co.il'));
    merchants.length = 0;
    config.sandbox.requires_restaurant_selection = false;
    await page.goto(development + '/dashboard/foody-billing');
    await page.getByText('Sandbox · Test payments').waitFor();
    await key.waitFor();
    assert.equal(await page.getByRole('button', { name: 'Production', exact: true }).count(), 0);
    assert.equal(await page.getByLabel('CST test restaurant').count(), 0);
    await page.getByRole('button', { name: 'Save sandbox settings' }).click();
    await page.getByText('Sandbox settings saved.').waitFor();
    assert.equal(writes.length, 3);
    assert.equal(writes[2].data.cst_test_restaurant_id, undefined);
    assert.ok(merchants.every(([url, env]) => url === 'https://dev-api.foody-pos.co.il' && env === 'sandbox'));
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
