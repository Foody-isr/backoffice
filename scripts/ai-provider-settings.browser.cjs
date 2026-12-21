// Exercise the account controls on a local Backoffice build with synthetic API responses.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.FOODY_BROWSER_PLAYWRIGHT_PATH || 'playwright');

const origin = 'http://127.0.0.1:19084';

async function run() {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    await page.addInitScript(() => {
      localStorage.setItem('foody_backoffice_portal_session', 'fp1s.ZGVtbw.test.00');
      localStorage.setItem('foody_admin_user', JSON.stringify({ id: 7, role: 'superadmin', full_name: 'Demo' }));
    });
    let profile = { provider: '', demo_enabled: false, openai_configured: false,
      anthropic_configured: false, source: 'none', effective_provider: '', server_openai: true, server_anthropic: true };
    const edits = [];
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (!url.pathname.startsWith('/api/v1/')) return url.origin === origin ? route.continue() : route.abort();
      if (url.pathname === '/api/v1/auth/refresh') return route.fulfill({ json: { token: 'fp1s.ZGVtbw.test.00' } });
      if (url.pathname === '/api/v1/admin/ai-usage') {
        assert.equal(req.method(), 'GET');
        const month = url.searchParams.get('month');
        const base = { month, provider: 'openai', model: 'gpt-4.1-mini', input_tokens: 800, output_tokens: 100, calls: 2,
          unpriced_calls: 0, rate_version: '2026-12-21', cost_nano_usd: 480000, payer: 'foody' };
        return route.fulfill({ json: { month, currency: 'USD', rows: month === '2025-01' ? [] : [
          { ...base, restaurant_id: 7, restaurant_name: 'Demo Cafe', feature: 'guest_order' },
          { ...base, restaurant_id: 7, restaurant_name: 'Demo Cafe', feature: 'assistant', payer: 'restaurant' },
          { ...base, restaurant_id: 9, restaurant_name: 'Demo Deli', feature: 'assistant', unpriced_calls: 2, cost_nano_usd: 0 },
          { ...base, restaurant_id: 0, feature: 'support' },
        ] } });
      }
      if (url.pathname !== '/api/v1/admin/ai-provider') return route.fulfill({ json: {} });
      if (req.method() === 'PUT') {
        const patch = req.postDataJSON();
        edits.push(patch);
        const provider = patch.provider ?? profile.provider;
        const enabled = patch.demo_enabled ?? profile.demo_enabled;
        profile = { ...profile, provider, demo_enabled: enabled, source: 'foody',
          effective_provider: provider, openai_configured: true, anthropic_configured: true };
      }
      return route.fulfill({ json: profile });
    });
    await page.goto(origin + '/dashboard/ai-providers');
    const usage = page.getByRole('region', { name: 'AI usage' });
    await usage.getByText('Demo Cafe · #7').click();
    await usage.getByText('Guest ordering assistant').waitFor();
    await usage.getByText('Foody platform').waitFor();
    await usage.getByText('$0.00096', { exact: true }).first().waitFor();
    await usage.getByLabel('Find a restaurant').fill('deli');
    assert.equal(await usage.locator('summary').count(), 1);
    await usage.getByText('Demo Deli · #9').click();
    await usage.getByText('—', { exact: true }).first().waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await usage.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await usage.locator('input[type=month]').fill('2025-01');
    await usage.getByText('No provider calls recorded this month.').waitFor();
    await page.setViewportSize({ width: 1280, height: 800 });
    const save = page.getByRole('button', { name: 'Save AI account' });
    const provider = page.getByLabel('Active provider');
    const demos = page.getByLabel('Allow Foody to fund approved restaurant demos');
    await provider.waitFor();
    assert.ok(await save.isDisabled());
    await demos.check();
    await page.getByLabel('Use existing Foody server keys for empty slots').check();
    await save.click();
    await page.getByText('Billed to Foody · OpenAI', { exact: true }).waitFor();
    assert.deepEqual(edits[0], { provider: 'openai', demo_enabled: true, import_server_keys: true });
    await page.reload();
    for (const label of ['OpenAI API key', 'Claude (Anthropic) API key']) {
      const field = page.getByLabel(label, { exact: true });
      assert.equal(await field.getAttribute('type'), 'password');
      assert.equal(await field.inputValue(), '');
    }
    assert.equal(await page.getByText('Key saved. Leave empty to keep it.', { exact: true }).count(), 2);
    await provider.selectOption('anthropic');
    await save.click();
    await page.getByText('Billed to Foody · Claude (Anthropic)', { exact: true }).waitFor();
    assert.deepEqual(edits[1], { provider: 'anthropic' });
    await demos.uncheck();
    await save.click();
    await page.getByText('AI account settings saved.').waitFor();
    assert.equal(await demos.isChecked(), false);
    assert.deepEqual(edits[2], { demo_enabled: false });
    console.log('Verified server-side import, billing status, masked fields, provider switching and demo shutdown.');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
