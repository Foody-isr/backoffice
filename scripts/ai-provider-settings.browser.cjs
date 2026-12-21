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
    const suggested = {
      usd_ils_x10000: 40000,
      included: { 'plan/integral': 12000, trial: 300 },
      overage_rates_minor: { 'plan/integral': 4, trial: 0 },
      margins_bps: { 'plan/integral': 7500, trial: 8000 },
      rates: Object.fromEntries(['assistant', 'guest_order', 'stock_ocr', 'lab_recipe', 'menu_image', 'stock_voice']
        .map(code => [code, { mode: 'plan', margin_bps: 0 }])),
    };
    let pricing = {
      revision: 0, show_in_admin: false, plans: [{ key: 'plan/integral', name: 'Foody Integral' }, { key: 'trial', name: 'Trial' }],
      ...suggested, suggested, free_token_minor: 5,
      openai_text: { model: 'gpt-4.1-mini', input_nano_usd: 400, cached_nano_usd: 100, output_nano_usd: 1600 },
    };
    const saves = [];
    let stale = false;
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (!url.pathname.startsWith('/api/v1/')) return url.origin === origin ? route.continue() : route.abort();
      if (url.pathname === '/api/v1/auth/refresh') return route.fulfill({ json: { token: 'fp1s.ZGVtbw.test.00' } });
      if (url.pathname === '/api/v1/admin/ai-pricing') {
        if (req.method() === 'PUT') {
          if (stale) return route.fulfill({ status: 409, json: { error: 'AI pricing changed. Reload the latest revision.' } });
          const patch = req.postDataJSON();
          saves.push(patch);
          pricing = { ...pricing, ...patch, revision: pricing.revision + 1 };
        }
        return route.fulfill({ json: pricing });
      }
      if (url.pathname === '/api/v1/admin/restaurants/7') {
        return route.fulfill({ json: { restaurant: { id: 7, name: 'Demo Cafe', created_at: '2026-01-01' } } });
      }
      if (url.pathname === '/api/v1/admin/restaurants/7/ai-usage') {
        assert.equal(req.method(), 'GET');
        const month = url.searchParams.get('month');
        const row = { month, restaurant_id: 7, feature: 'assistant', provider: 'openai', model: 'gpt-4.1-mini',
          input_tokens: 400000, output_tokens: 50000, calls: 100, rate_version: '2026-12-21', cost_nano_usd: 240000000 };
        return route.fulfill({ json: { month, currency: 'USD', rows: [
          { ...row, payer: 'foody', unpriced_calls: month === '2025-01' ? 1 : 0 },
          { ...row, payer: 'restaurant', unpriced_calls: 0 },
        ], simulation: {
          restaurant_id: 7, revision: 1, included: 90, used: 96, remaining: 0, overage_tokens: 6,
          usd_ils_x10000: 40000, unpriced_calls: month === '2025-01' ? 1 : 0,
          extra_token_minor: 4, overage_minor: 24, lines: { assistant: { calls: 100, margin_bps: 7500, free: false,
            cost_nano_usd: 240000000, unpriced_calls: month === '2025-01' ? 1 : 0, credits: 96 } },
        } } });
      }
      if (url.pathname === '/api/v1/admin/restaurants/7/ai-provider') return route.fulfill({ json: profile });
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
    await page.getByRole('link', { name: 'AI pricing and included tokens' }).click();
    const calc = page.locator('section').filter({ has: page.getByRole('heading', { name: 'OpenAI call calculator' }) }).last();
    await calc.getByText('0.0256', { exact: true }).waitFor();
    const cached = calc.getByLabel('Cached input', { exact: true });
    await cached.fill('60');
    await calc.getByText('0.0184', { exact: true }).waitFor();
    await cached.fill('90');
    await calc.getByRole('alert').waitFor();
    await cached.fill('0');
    await calc.getByLabel('Input tokens', { exact: true }).fill('20');
    await calc.getByLabel('Output tokens', { exact: true }).fill('80');
    await calc.getByText('0.0544', { exact: true }).waitFor();
    await calc.getByRole('button', { name: 'Use for Foody AI' }).click();
    assert.equal(await page.getByLabel('Foody AI API cost', { exact: true }).inputValue(), '0.000136');
    await page.getByRole('button', { name: 'Try example' }).click();
    await page.getByText(/68[.]16/).first().waitFor();
    const included = page.getByLabel('Foody Integral included tokens');
    const price = page.getByLabel('Foody Integral extra token price');
    const margin = page.getByLabel('Foody Integral gross margin');
    const fx = page.getByLabel('ILS per USD', { exact: true });
    assert.equal(await included.inputValue(), '12000');
    assert.equal(await price.inputValue(), '0.04');
    assert.equal(await page.getByLabel('Trial included tokens').inputValue(), '300');
    assert.equal(saves.length, 0);
    const saveRates = page.getByRole('button', { name: 'Save pricing' });
    await price.fill('-1');
    assert.ok(await saveRates.isDisabled());
    await price.fill('0.05');
    await included.fill('10000');
    await margin.fill('100');
    assert.ok(await saveRates.isDisabled());
    await margin.fill('80');
    await fx.fill('0');
    assert.ok(await saveRates.isDisabled());
    await fx.fill('3.5');
    await calc.getByText('0.0476', { exact: true }).waitFor();
    await page.getByLabel('Foody AI pricing', { exact: true }).selectOption('custom');
    await page.getByLabel('Foody AI margin', { exact: true }).fill('75');
    await calc.getByText('0.03808', { exact: true }).waitFor();
    await page.getByLabel('Document text recognition pricing').selectOption('free');
    await page.getByLabel('Show the monthly simulation').check();
    await saveRates.click();
    await page.getByText(/Saved revision 1/).waitFor();
    assert.deepEqual(Object.keys(saves[0]).sort(), ['included', 'margins_bps', 'overage_rates_minor', 'rates', 'revision', 'show_in_admin', 'usd_ils_x10000']);
    assert.deepEqual(saves[0].rates.assistant, { mode: 'custom', margin_bps: 7500 });
    assert.equal(saves[0].rates.stock_ocr.mode, 'free');
    assert.equal(saves[0].margins_bps['plan/integral'], 8000);
    assert.equal(saves[0].usd_ils_x10000, 35000);
    assert.equal(saves[0].included['plan/integral'], 10000);
    assert.equal(saves[0].overage_rates_minor['plan/integral'], 5);
    assert.equal(saves[0].show_in_admin, true);
    await page.reload();
    await page.getByRole('button', { name: 'Try example' }).waitFor();
    assert.equal(await price.inputValue(), '0.05');
    await page.getByRole('button', { name: 'Load suggested pricing' }).click();
    assert.equal(await price.inputValue(), '0.04');
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    assert.equal(await price.inputValue(), '0.05');
    assert.equal(await page.getByLabel('Foody AI calls', { exact: true }).inputValue(), '0');
    stale = true;
    await price.fill('0.15');
    await saveRates.click();
    await page.getByText(/Someone else saved a newer revision/).waitFor();
    assert.equal(saves.length, 1);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.locator('form').last().evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.goto(origin + '/dashboard/restaurants/7');
    await page.getByRole('button', { name: 'AI account', exact: true }).click();
    await page.getByText('Monthly Foody tokens · simulation').waitFor();
    await page.getByText('75.0%', { exact: true }).waitFor();
    await page.getByText(/Saved conversion rate · 4/).waitFor();
    await page.getByText(/Extra tokens · 6 × .*0[.]04 = .*0[.]24/).waitFor();
    await usage.locator('input[type=month]').fill('2025-01');
    await page.getByText(/Margin unavailable/).waitFor();
    assert.equal(edits.length, 3);
    console.log('Verified account controls, monthly reports, pricing scenarios, saves and conflict handling.');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
