// Test first production offers against a local build with synthetic API responses.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.FOODY_BROWSER_PLAYWRIGHT_PATH || 'playwright');
const origin = 'http://127.0.0.1:19083';
const target = '/dashboard/restaurants/19';
const owner = 'https://admin.foody-pos.co.il/19/billing';
const catalog = {
  revision: 8, plans: [{ id: 'studio', name: { en: 'Studio' }, published: true, monthly_minor: 99000 },
    { id: 'draft', name: { en: 'Hidden' }, published: false, monthly_minor: 500 }],
  products: [{ id: 'orders', name: { en: 'Orders' }, monthly_minor: 59000 }], tariffs: [],
};
const seats = { pos: 0, chef: 0, kds: 0 };
const base = { environment: 'production', plan_catalog: catalog, lifecycle: { state: 'available', can_publish: true },
  offer: null, owner_url: owner, checkout_enabled: true, monthly_enabled: true };
const price = { total_minor: 11800, net_minor: 10000, vat_minor: 1800 };
const sample = { id: 7, version: 1, title: 'Studio', includes: 'Software', terms: 'Private terms', tax_mode: 'ht',
  monthly_minor: 10000, annual_minor: 120000, start_date: '2026-01-01', monthly: price, annual: price };

async function run() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    page.setDefaultTimeout(7500);
    await page.addInitScript(() => {
      localStorage.setItem('foody_backoffice_portal_session', 'fp1p.e30.fixture.00');
      localStorage.setItem('foody_admin_user', JSON.stringify({ id: 7, role: 'superadmin', full_name: 'Demo' }));
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
    });
    const writes = [], errors = [];
    let view = base;
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname;
      if (!path.startsWith('/api/v1/')) {
        return url.origin === origin && req.method() === 'GET' ? route.continue() : route.abort();
      }
      const reply = (json, status = 200) => route.fulfill({ status, json });
      if (path.endsWith('/auth/refresh')) return reply({ token: 'fp1p.e30.fixture.00' });
      if (path.endsWith('/admin/restaurants/19')) return reply({ restaurant: {
        id: 19, name: 'Demo', slug: 'demo', created_at: '2026-01-01', features: [], plan: { plan_tier: 'enterprise' },
      } });
      if (path.endsWith('/19/subscription')) return reply({ error: 'subscription not found' }, 404);
      if (path.endsWith('/foody-billing/catalog')) return reply(catalog);
      if (path.endsWith('/foody-billing/documents')) {
        assert.equal(url.searchParams.get('restaurant_id'), '19');
        return reply({ documents: [{ id: 42, revision: 3, number: 'Q-42', title: 'Studio' }] });
      }
      if (path.endsWith('/19/foody-billing')) return reply(view);
      if (path.endsWith('/19/foody-billing/offer/preview')) return reply({ ...sample, commercial_source: req.postDataJSON() });
      if (path.endsWith('/19/foody-billing/offer') && req.method() === 'PUT') {
        const data = req.postDataJSON();
        writes.push(data);
        return reply({ ...base, plan_catalog: undefined, offer: { ...sample, ...data, scope: { modules: ['orders'] } },
          onboarding: { mode: 'private', inherited_access: true, trial_days: 0, trial_allowed: [], licences: seats,
            catalog, selection: ['orders'], access: { seats, modules: [], status: 'pending' } } });
      }
      if (req.method() !== 'GET') errors.push('Unexpected write');
      return reply({});
    });

    await page.goto(origin + target);
    await page.getByRole('button', { name: 'Copy owner billing link' }).click();
    assert.equal(await page.evaluate(() => window.copied), owner);
    await page.getByText('Publish a private offer', { exact: true }).click();
    const publish = page.getByRole('button', { name: 'Publish offer', exact: true });
    const source = page.getByLabel('Offer source');
    await source.selectOption('custom');
    const access = page.getByLabel('Access after payment');
    await access.waitFor();
    assert.equal(await publish.isDisabled(), true);
    await access.selectOption('module:orders:8');
    assert.equal(await access.locator('option[value="plan:draft:8"]').count(), 0);
    await page.getByLabel('Offer name').fill('Custom demo');
    await page.getByLabel('Offer description').fill('Orders');
    await page.getByLabel('Terms, exclusions and cancellation').fill('Negotiated rates');
    await page.getByLabel('Monthly amount (ILS)').fill('300');
    await page.getByLabel('Annual amount (ILS)').fill('3300');
    await page.getByLabel('Agreed VAT treatment').selectOption('ttc');
    await publish.click();
    await page.getByText('Private offer published.', { exact: false }).waitFor();
    assert.deepEqual(writes[0].access_source, { kind: 'module', id: 'orders', revision: 8 });
    assert.equal(writes[0].expected_version, 0);
    assert.equal(writes[0].monthly_minor, 30000);
    assert.equal(writes[0].annual_minor, 330000);

    await page.goto(origin + target + '?quotation=42&revision=3');
    await access.selectOption('plan:studio:8');
    await publish.click();
    await page.getByText('Private offer published.', { exact: false }).waitFor();
    assert.deepEqual(writes[1].source, { kind: 'quote', id: '42', revision: 3 });
    assert.equal(writes[1].access_source.id, 'studio');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origin + target);
    await page.getByText('Publish a private offer', { exact: true }).click();
    await page.getByLabel('Foody plan or module').selectOption('plan:studio:8');
    await page.getByRole('button', { name: 'Customize this offer' }).click();
    assert.equal(await access.inputValue(), 'plan:studio:8');
    await source.selectOption('catalogue');
    await page.getByLabel('Foody plan or module').selectOption('module:orders:8');
    await publish.click();
    await page.getByText('Private offer published.', { exact: false }).waitFor();
    assert.equal(writes[2].access_source, undefined);
    assert.deepEqual(writes[2].source, { kind: 'module', id: 'orders', revision: 8 });

    view = { ...base, lifecycle: { state: 'paid', can_publish: false }, plan_catalog: undefined, owner_url: undefined };
    await page.goto(origin + target);
    await page.getByText('The existing contract is still in effect.').waitFor();
    assert.equal(await page.getByText('Publish a private offer', { exact: true }).count(), 0);
    assert.equal(writes.length, 3);
    assert.deepEqual(errors, []);
    await page.unrouteAll({ behavior: 'wait' });
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
