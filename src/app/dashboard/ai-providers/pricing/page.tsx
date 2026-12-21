'use client'

import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import { features, ils, unitLabels } from '@/lib/ai-pricing'
import { getAIPricing, saveAIPricing, type AIPricing } from '@/lib/api'

const number = new Intl.NumberFormat('en-IL')
const input = 'min-h-10 min-w-0 w-full rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-2 tabular-nums'
const grid = 'grid grid-cols-2 items-center gap-3 xl:grid-cols-[1.8fr_1.3fr_0.8fr_1fr_1fr_1fr]'
const panel = 'rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-6'

type Scenario = Record<string, { volume: string, cost: string }>
const sample: Record<string, [number, number, number]> = {
  assistant: [80, 25, 0.04], guest_order: [10, 75, 0.25], stock_ocr: [20, 100, 0.2],
  lab_recipe: [5, 150, 0.3], menu_image: [4, 250, 0.4], stock_voice: [0, 10, 0.03],
}

function fields(grid: AIPricing) {
  return Object.fromEntries(Object.entries(grid.rates).map(([name, r]) => [name, { unit: r.unit, price: String(r.price_minor / 100) }]))
}

function allowances(grid: AIPricing) {
  return Object.fromEntries(Object.entries(grid.included).map(([name, n]) => [name, String(n)]))
}

function amount(value: string, factor: number, max: number) {
  const n = Number(value) * factor
  return value !== '' && n >= 0 && n <= max && Math.abs(n - Math.round(n)) < 1e-6 ? Math.round(n) : NaN
}

/** Configure monthly allowances and model a pricing scenario without billing. */
export default function AIPricingPage() {
  const [current, setCurrent] = useState<AIPricing>()
  const [attempt, setAttempt] = useState(0)
  const [failure, setFailure] = useState(false)
  useEffect(() => {
    const ctl = new AbortController()
    setFailure(false)
    getAIPricing(ctl.signal).then(data => {
      if (!ctl.signal.aborted) setCurrent(data)
    }).catch(() => { if (!ctl.signal.aborted) setFailure(true) })
    return () => ctl.abort()
  }, [attempt])
  const reload = () => { setCurrent(undefined); setAttempt(n => n + 1) }
  return <div className="space-y-5 text-sm tabular-nums">
    <Link href="/dashboard/ai-providers" className="text-brand-700 hover:underline">← AI providers</Link>
    <div>
      <h1 className="text-2xl font-bold">AI pricing and included tokens</h1>
      <p className="mt-2 max-w-3xl text-[var(--fg-muted)]">Simulation only. 100 Foody tokens equal ₪1 before VAT. Saving updates estimates for the entire current UTC month. It never charges a restaurant or blocks usage.</p>
    </div>
    {failure ? <div role="alert">Could not load AI pricing. <button className="btn-secondary" onClick={reload}>Retry</button></div>
      : !current ? <p role="status">Loading AI pricing…</p> : <Editor initial={current} reload={reload} />}
  </div>
}

function Editor({ initial, reload }: { initial: AIPricing, reload: () => void }) {
  const [saved, setSaved] = useState(initial)
  const [prices, setPrices] = useState(() => fields(initial))
  const [included, setIncluded] = useState(() => allowances(initial))
  const [visible, setVisible] = useState(initial.show_in_admin)
  const [plan, setPlan] = useState(initial.plans[0].key)
  const [scenario, setScenario] = useState<Scenario>({})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const codes = Object.keys(saved.rates).sort((a, b) => Object.keys(features).indexOf(a) - Object.keys(features).indexOf(b))
  const rates = Object.fromEntries(codes.map(code => [code, {
    unit: prices[code].unit, price_minor: amount(prices[code].price, 100, 99999),
  }]))
  const credits = Object.fromEntries(saved.plans.map(p => [p.key, amount(included[p.key], 1, 100000000)]))
  const changed = visible !== saved.show_in_admin || saved.plans.some(p => credits[p.key] !== saved.included[p.key]) ||
    codes.some(key => rates[key].unit !== saved.rates[key].unit || rates[key].price_minor !== saved.rates[key].price_minor)
  const invalid = Object.values(credits).some(Number.isNaN) || codes.some(c => Number.isNaN(rates[c].price_minor))
  const lines = codes.map(code => {
    const row = scenario[code] ?? { volume: '0', cost: '0' }
    const volume = amount(row.volume, 1000, 99999000)
    const subtotal = Math.round(volume * rates[code].price_minor / 1000)
    const cost = volume * amount(row.cost, 1000, 999999)
    return { code, row, subtotal, cost }
  })
  const gross = lines.reduce((n, l) => n + l.subtotal, 0)
  const api = lines.reduce((n, l) => n + l.cost, 0) / 1000000
  const deduction = Math.min(gross, credits[plan])
  const net = (gross - deduction) / 100
  const valid = !invalid && Number.isFinite(net + api)

  function reset() {
    setPrices(fields(saved)); setIncluded(allowances(saved)); setVisible(saved.show_in_admin)
    setScenario({}); setError(''); setMessage('')
  }

  function example() {
    const draft = { ...prices }
    const rows: Scenario = {}
    for (const [code, [volume, price, cost]] of Object.entries(sample)) {
      if (!draft[code]) continue
      draft[code] = { price: String(price / 100), unit: saved.units[code][0] }
      rows[code] = { volume: String(volume), cost: String(cost) }
    }
    setScenario(rows); setPrices(draft); setIncluded({ ...included, [plan]: '1500' })
    setMessage('Example loaded for the selected plan. Review the six sample rates and the 1,500 included tokens before saving.')
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy || !valid || !changed) return
    setBusy(true); setError(''); setMessage('')
    try {
      const updated = await saveAIPricing({ revision: saved.revision, rates, included: credits, show_in_admin: visible })
      setSaved(updated); setPrices(fields(updated)); setIncluded(allowances(updated))
      setMessage('Saved revision ' + updated.revision + '. No charges were made.')
    } catch (e) {
      setError(e instanceof Error && e.message.includes('pricing changed') ? 'Someone else saved a newer revision. Reload it before editing.' : 'Pricing could not be saved. Check the values and try again.')
    } finally { setBusy(false) }
  }

  return <form onSubmit={save} onChange={() => setMessage('')}>
    <fieldset disabled={busy} className="min-w-0 space-y-5">
      <section className={panel}>
        <h2 className="text-lg font-semibold">Monthly Foody tokens per restaurant</h2>
        <p className="mt-1 text-[var(--fg-muted)]">A bundle has its own allowance. Standalone modules add up. An active trial uses the trial allowance. The same monthly limits apply to annual plans.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {saved.plans.map(p => <label key={p.key} className="grid gap-1">
            <span className="font-medium">{p.name}</span>
            <input type="number" inputMode="numeric" required min={0} step={1} max={100000000} className={input}
              aria-label={p.name + ' included tokens'} value={included[p.key]} onChange={e => setIncluded({ ...included, [p.key]: e.target.value })} />
            <span className="text-xs text-[var(--fg-muted)]">{Number.isFinite(credits[p.key]) ? ils.format(credits[p.key] / 100) : 'Enter whole tokens'}</span>
          </label>)}
        </div>
      </section>

      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Feature rates</h2>
          <button className="btn-secondary" type="button" onClick={example}>Try example</button>
        </div>
        <p className="my-3 max-w-3xl text-[var(--fg-muted)]">Choose a measured unit and a price in ₪ before VAT. One action can require several successful provider calls. Only usage covered by Foody counts. A zero rate makes a feature free.</p>
        <div className="mb-4 rounded-lg bg-[var(--surface-2)] p-4">
          <label className="flex flex-wrap items-center gap-2 font-medium">Simulate one month for
            <select className={input + ' sm:max-w-xs'} value={plan} onChange={e => setPlan(e.target.value)}>
              {saved.plans.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}
            </select>
          </label>
          <p className="mt-2 text-xs text-[var(--fg-muted)]">Volume and API cost per unit are scenario inputs in this browser only. Actual provider costs stay in the USD usage report.</p>
          {valid && <dl aria-live="polite" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {[
              ['Value', ils.format(gross / 100)], ['Included used', ils.format(deduction / 100)],
              ['Overage before VAT', ils.format(net)], ['API cost', ils.format(api)],
              ['After API cost', ils.format(net - api)], ['Margin', net > 0 ? ((net - api) / net * 100).toFixed(1) + '%' : '—'],
            ].map(([name, value]) => <div key={name}><dt className="text-xs">{name}</dt><dd className="break-words text-lg font-semibold">{value}</dd></div>)}
          </dl>}
        </div>
        <div className={grid + ' hidden pb-2 text-xs font-medium text-[var(--fg-muted)] xl:grid'}>
          <div>Feature</div><div>Unit</div><div>Volume</div><div>Price / unit (₪)</div><div>API cost / unit (₪)</div><div className="text-right">Subtotal</div>
        </div>
        {lines.map(({ code, row, subtotal }) => {
          const name = features[code] ?? code
          const price = prices[code]
          const update = (change: Partial<typeof row>) => setScenario({ ...scenario, [code]: { ...row, ...change } })
          return <div key={code} className={grid + ' border-t border-[var(--line)] py-3'}>
            <div className="font-medium">{name}
              <span className="block text-xs font-normal text-[var(--fg-muted)]">{Number.isFinite(rates[code].price_minor) && number.format(rates[code].price_minor) + ' Foody tokens / unit'}</span>
            </div>
            <label><span className="text-xs xl:hidden">Unit</span>
              <select aria-label={name + ' unit'} className={input} value={price.unit} onChange={e => {
                setPrices({ ...prices, [code]: { ...price, unit: e.target.value } })
                update({ volume: '0', cost: '0' })
              }}>
                {saved.units[code].map(u => <option key={u} value={u}>{unitLabels[u]}</option>)}
              </select>
            </label>
            <label><span className="text-xs xl:hidden">Volume</span>
              <input aria-label={name + ' volume'} type="number" min={0} max={99999} step="0.001" required className={input} value={row.volume} onChange={e => update({ volume: e.target.value })} />
            </label>
            <label><span className="text-xs xl:hidden">Price / unit (₪)</span>
              <input aria-label={name + ' price'} type="number" min={0} max={999.99} step="0.01" required className={input} value={price.price}
                onChange={e => setPrices({ ...prices, [code]: { ...price, price: e.target.value } })} />
            </label>
            <label><span className="text-xs xl:hidden">API cost / unit (₪)</span>
              <input aria-label={name + ' API cost'} type="number" min={0} max={999.999} step="0.001" required className={input} value={row.cost} onChange={e => update({ cost: e.target.value })} />
            </label>
            <strong className="break-words text-right">{Number.isFinite(subtotal) ? ils.format(subtotal / 100) : '—'}</strong>
          </div>
        })}
      </section>
      <section className={panel}>
        <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={visible} onChange={e => setVisible(e.target.checked)} />
          Show the monthly simulation to owners in Foody Admin
        </label>
        <p className="mt-1 text-xs text-[var(--fg-muted)]">Owners always keep their measured usage report. This option only controls the Foody token estimate.</p>
      </section>
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--surface)] py-3">
        <div className="min-w-0 flex-1 text-xs">
          {!valid ? <p role="alert">Check token amounts, prices, volumes and API costs.</p>
            : error ? <p role="alert">{error} <button className="underline" type="button" onClick={reload}>Reload saved rates</button></p>
              : <p role="status">{message || (changed ? 'Unsaved changes' : 'Revision ' + saved.revision)}</p>}
        </div>
        <button type="button" className="btn-secondary" onClick={reset}>Reset</button>
        <button className="btn-primary" type="submit" disabled={!changed || !valid || busy}>{busy ? 'Saving…' : 'Save pricing'}</button>
      </div>
    </fieldset>
  </form>
}
