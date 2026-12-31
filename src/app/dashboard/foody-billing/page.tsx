'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getApiEnvironment, getFoodyMerchant, listRestaurants, saveFoodyMerchant, type FoodyMerchant, type FoodyMerchantField } from '@/lib/api';

type Environment = FoodyMerchant['environment'];
const fields: { key: FoodyMerchantField; label: string; max: number }[] = [
  { key: 'user_id', label: 'Verifone user ID', max: 255 },
  { key: 'api_key', label: 'API key', max: 2048 },
  { key: 'entity_id', label: 'Foody merchant entity ID', max: 100 },
  { key: 'checkout_contract_id', label: 'Hosted Checkout / CVV contract ID', max: 100 },
  { key: 'token_contract_id', label: 'Recurring / No-CVV contract ID', max: 100 },
  { key: 'token_scope', label: 'Reuse token scope ID', max: 100 },
];

/** Manage Foody's subscription merchants independently of restaurant orders. */
export default function FoodyMerchantPage() {
  const [environment, setEnvironment] = useState<Environment>();
  const [saving, setSaving] = useState(false);
  useEffect(() => { setEnvironment(getApiEnvironment() === 'production' ? 'production' : 'sandbox'); }, []);
  return <main className="max-w-3xl space-y-5">
    <header>
      <h1 className="text-2xl font-bold text-gray-900">Foody billing</h1>
      <p className="mt-2 text-sm text-gray-600">Manage the Verifone account that receives payments for Foody software subscriptions.</p>
    </header>
    {environment && getApiEnvironment() === 'production' &&
      <div role="group" aria-label="Billing environment" className="flex gap-6 border-b border-gray-200">
        {(['production', 'sandbox'] as const).map(mode =>
          <button key={mode} type="button" aria-pressed={environment === mode} disabled={saving}
            onClick={() => setEnvironment(mode)}
            className={'-mb-px border-b-2 px-1 py-3 text-sm font-semibold ' + (mode === environment
              ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-900')}>
            {mode === 'production' ? 'Production' : 'Sandbox'}
          </button>)}
      </div>}
    {environment && <MerchantForm key={environment} environment={environment} onSaving={setSaving} />}
  </main>;
}

function MerchantForm({ environment, onSaving }: { environment: Environment; onSaving: (value: boolean) => void }) {
  const live = environment === 'production';
  const [merchant, setMerchant] = useState<FoodyMerchant | null>(null);
  const [restaurants, setRestaurants] = useState<{ id: number; name: string }[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const lock = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    let current = true;
    async function load() {
      setLoading(true); setMerchant(null); setError(''); setNotice('');
      try {
        const config = await getFoodyMerchant(environment);
        const options = !live && config.requires_restaurant_selection ? (await listRestaurants()).restaurants : [];
        if (current) { setRestaurants(options); setMerchant(config); }
      } catch {
        if (current) setError(live ? 'Production settings are unavailable. Check the production API before entering live credentials.' : 'Could not load sandbox settings.');
      } finally { if (current) setLoading(false); }
    }
    void load();
    return () => { current = false; };
  }, [environment, live, reload]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!merchant || merchant.environment !== environment || lock.current || loading) return;
    const data = new FormData(event.currentTarget);
    const values: Partial<Record<FoodyMerchantField, string>> = {};
    for (const { key } of fields) {
      const value = String(data.get(key) ?? '').trim();
      if (value) values[key] = value;
    }
    const enabled = data.has('enabled');
    const recurring = data.has('recurring_enabled');
    const invoice = live && data.has('invoice4u_enabled');
    const missing = fields.filter(({ key }, i) => (i < 4 ? enabled || (live && recurring) : recurring) && !values[key] && !merchant.configured[key]);
    if (missing.length || live && (enabled || recurring) && !invoice) {
      setError(missing.length ? 'Complete ' + missing.map(field => field.label).join(', ') + '.' : 'Confirm the Invoice4U receipt contract before enabling real payments.');
      setNotice(''); return;
    }
    lock.current = true; onSaving(true); setLoading(true); setError(''); setNotice('');
    try {
      const next = await saveFoodyMerchant({
        environment, revision: merchant.revision, enabled, recurring_enabled: recurring, invoice4u_enabled: invoice, ...values,
        ...(!live && merchant.requires_restaurant_selection && { cst_test_restaurant_id: Number(data.get('test_restaurant')) }),
      });
      setMerchant(next);
      setNotice(live ? 'Production settings saved. No payment was made.' : 'Sandbox settings saved.');
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      setError(code === 'foody_billing_conflict' || code === 'foody_billing_payment_pending'
        ? 'Reload before editing. Pending payments and active renewals must keep their original merchant and contracts.'
        : code === 'foody_billing_invalid'
          ? live ? 'Check the production IDs, the separate CVV and No-CVV contracts and the receipt settings.' : 'Check the sandbox credentials and select a restaurant without a modular subscription.'
          : 'Could not confirm the save. Reload the stored settings before trying again.');
    } finally {
      form.current?.reset(); lock.current = false; setLoading(false); onSaving(false);
    }
  }

  return <>
    <div className={'rounded-lg border-l-4 px-4 py-3 text-sm ' + (live ? 'border-amber-600 bg-amber-50 text-amber-950' : 'border-blue-500 bg-blue-50 text-blue-950')}>
      <strong>{live ? 'Production · Real payments' : 'Sandbox · Test payments'}</strong>
      <p className="mt-1">{live
        ? 'Use Foody’s live EMEA credentials. Eligible owners can pay for plans in Foody Admin when checkout is enabled. The CST test restaurant stays excluded.'
        : 'Use only Verifone CST credentials here. No real money is collected.'}</p>
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
    {loading && !merchant && <p role="status">Loading settings…</p>}
    {merchant && <form ref={form} key={merchant.revision} onSubmit={save} autoComplete="off" className="rounded-xl border border-gray-200 bg-white p-5 sm:p-6">
      <fieldset disabled={loading} className="space-y-5">
        <legend className="text-lg font-semibold text-gray-900">Verifone credentials</legend>
        <p className="text-sm text-gray-600">Leave a saved field blank to keep its value. Each environment has its own credentials.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map(({ key, label, max }) => <label key={key} className="text-sm font-medium text-gray-900">
            {label}
            <input name={key} type="password" autoComplete="new-password" spellCheck={false} maxLength={max}
              placeholder={merchant.configured[key] ? 'Saved · enter to replace' : 'Not configured'}
              className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2" />
          </label>)}
        </div>
        {!live && merchant.requires_restaurant_selection && <label className="block text-sm font-medium">
          CST test restaurant
          <select name="test_restaurant" defaultValue={merchant.cst_test_restaurant_id}
            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2">
            <option value="0">None · disable CST subscriptions on production</option>
            {restaurants.filter(r => r.id > 0).map(r => <option key={r.id} value={r.id}>{r.name} (#{r.id})</option>)}
          </select>
          <span className="mt-1 block font-normal text-gray-600">Only this restaurant uses CST. Past test offers stay in the sandbox.</span>
        </label>}
        <div className="space-y-4 border-t border-gray-200 pt-5 text-sm">
          {live && <label className="flex items-start gap-3"><input className="mt-1" type="checkbox" name="invoice4u_enabled" defaultChecked={merchant.invoice4u_enabled} />
            <span>Foody’s Invoice4U receipt contract is active in Verifone Central
              <span className="block text-gray-600">Verifone will request a tax invoice-receipt for each sale.</span></span></label>}
          <label className="flex items-start gap-3"><input className="mt-1" type="checkbox" name="enabled" defaultChecked={merchant.enabled} />
            <span>{live ? 'Allow owners to start paid subscriptions' : 'Allow new sandbox checkouts'}
              {live && <span className="block text-gray-600">Turning this off pauses new checkouts. Scheduled renewals are controlled separately.</span>}</span></label>
          <label className="flex items-start gap-3"><input className="mt-1" type="checkbox" name="recurring_enabled" defaultChecked={merchant.recurring_enabled} />
            <span>{live ? 'Enable monthly and annual automatic payments' : 'Enable monthly and annual recurring payments on the CST contract'}
              {live && <span className="block text-gray-600">Requires the No-CVV contract and a reusable token scope. Annual prepayment is available without renewal.</span>}</span></label>
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="submit" className="rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{live ? 'Save production settings' : 'Save sandbox settings'}</button>
          <button type="button" onClick={() => setReload(n => n + 1)} className="rounded-lg border px-4 py-2 text-sm font-medium">Reload</button>
        </div>
      </fieldset>
    </form>}
    {!merchant && !loading && <button onClick={() => setReload(n => n + 1)} className="rounded-lg border px-4 py-2 text-sm">Reload</button>}
  </>;
}
