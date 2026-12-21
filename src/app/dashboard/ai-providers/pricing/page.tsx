'use client'

import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import { features, ils, tokens } from '@/lib/ai-pricing'
import { getAIPricing, saveAIPricing, type AIPricing, type AIPricingGrid } from '@/lib/api'

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 9 })
const unitCost = new Intl.NumberFormat('en-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 9 })
const input = 'min-h-10 min-w-0 w-full rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-2 tabular-nums'
const grid = 'grid grid-cols-2 items-center gap-3 xl:grid-cols-[1.6fr_1.2fr_1fr_0.9fr_1.1fr_1fr]'
const panel = 'rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-6'

type Scenario = Record<string, { volume: string, cost: string }>
type Mode = AIPricingGrid['rates'][string]['mode']

function fields(grid: AIPricingGrid) {
  return Object.fromEntries(Object.entries(grid.rates).map(([name, r]) => [name, {
    mode: r.mode, margin: String(r.margin_bps / 100),
  }]))
}

function planFields(grid: AIPricingGrid) {
  return Object.fromEntries(Object.entries(grid.included).map(([name, n]) => [name, {
    included: String(n), extra: String(grid.overage_rates_minor[name] / 100), margin: String(grid.margins_bps[name] / 100),
  }]))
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
      if (!data.suggested || !data.margins_bps || !data.openai_text || !data.free_token_minor) throw new Error('Incompatible pricing grid')
      if (!ctl.signal.aborted) setCurrent(data)
    }).catch(() => { if (!ctl.signal.aborted) setFailure(true) })
    return () => ctl.abort()
  }, [attempt])
  const reload = () => { setCurrent(undefined); setAttempt(n => n + 1) }
  return <div className="space-y-5 text-sm tabular-nums">
    <Link href="/dashboard/ai-providers" className="text-brand-700 hover:underline">← AI providers</Link>
    <div>
      <h1 className="text-2xl font-bold">AI pricing and included tokens</h1>
      <p className="mt-2 max-w-3xl text-[var(--fg-muted)]">Simulation only. Foody tokens reflect provider costs and your target gross margin. Each plan sets a monthly allowance and a pre-VAT price for extra tokens. Saving recalculates the current UTC month without charging or blocking restaurants.</p>
    </div>
    {failure ? <div role="alert">Could not load AI pricing. <button className="btn-secondary" onClick={reload}>Retry</button></div>
      : !current ? <p role="status">Loading AI pricing…</p> : <Editor initial={current} reload={reload} />}
  </div>
}

function Editor({ initial, reload }: { initial: AIPricing, reload: () => void }) {
  const [saved, setSaved] = useState(initial)
  const [settings, setSettings] = useState(() => fields(initial))
  const [offers, setOffers] = useState(() => planFields(initial))
  const [exchange, setExchange] = useState(String(initial.usd_ils_x10000 / 10000))
  const [exampleInput, setExampleInput] = useState({ input: '80', cached: '0', output: '20' })
  const [visible, setVisible] = useState(initial.show_in_admin)
  const [plan, setPlan] = useState(initial.plans[0].key)
  const [scenario, setScenario] = useState<Scenario>({})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const codes = Object.keys(saved.rates).sort((a, b) => Object.keys(features).indexOf(a) - Object.keys(features).indexOf(b))
  const fx = amount(exchange, 10000, 1000000)
  const rates = Object.fromEntries(codes.map(code => [code, {
    mode: settings[code].mode, margin_bps: settings[code].mode === 'custom' ? amount(settings[code].margin, 100, 9900) : 0,
  }]))
  const credits = Object.fromEntries(saved.plans.map(p => [p.key, amount(offers[p.key].included, 1, 100000000)]))
  const extra = Object.fromEntries(saved.plans.map(p => [p.key, amount(offers[p.key].extra, 100, 99999)]))
  const margins = Object.fromEntries(saved.plans.map(p => [p.key, amount(offers[p.key].margin, 100, 9900)]))
  const changed = saved.revision === 0 || visible !== saved.show_in_admin || fx !== saved.usd_ils_x10000 ||
    saved.plans.some(p => credits[p.key] !== saved.included[p.key] || extra[p.key] !== saved.overage_rates_minor[p.key] ||
      margins[p.key] !== saved.margins_bps[p.key]) ||
    codes.some(key => rates[key].mode !== saved.rates[key].mode || rates[key].margin_bps !== saved.rates[key].margin_bps)
  const valid = fx > 0 && saved.plans.every(p => Number.isFinite(credits[p.key] + extra[p.key] + margins[p.key])) &&
    codes.every(code => Number.isFinite(rates[code].margin_bps))
  const model = saved.openai_text
  const inputCount = amount(exampleInput.input, 1, 100000000)
  const cached = amount(exampleInput.cached, 1, inputCount)
  const output = amount(exampleInput.output, 1, 100000000)
  const sampleUSD = ((inputCount - cached) * model.input_nano_usd + cached * model.cached_nano_usd + output * model.output_nano_usd) / 1e9
  const sampleILS = sampleUSD * fx / 10000
  const reference = (extra[plan] || saved.free_token_minor) / 100
  const target = (code: string) => rates[code]?.mode === 'custom' ? rates[code].margin_bps : margins[plan]
  const convert = (code: string, cost: number) => rates[code]?.mode === 'free' ? 0 : cost / (1 - target(code) / 10000) / reference
  const sampleTokens = convert('assistant', sampleILS)
  const lines = codes.map(code => {
    const row = scenario[code] ?? { volume: '0', cost: '0' }
    const volume = amount(row.volume, 1, 100000000)
    const cost = volume * amount(row.cost, 1e9, 1e12) / 1e9 * fx / 10000
    return { code, row, subtotal: convert(code, cost), cost }
  })
  const used = lines.reduce((n, l) => n + l.subtotal, 0)
  const api = lines.reduce((n, l) => n + l.cost, 0)
  const excess = Math.max(0, used - credits[plan])
  const net = Math.round(excess * extra[plan]) / 100

  function loadGrid(grid: AIPricingGrid) {
    setSettings(fields(grid)); setOffers(planFields(grid)); setExchange(String(grid.usd_ils_x10000 / 10000))
    setScenario({}); setError(''); setMessage('')
  }

  function reset() {
    loadGrid(saved); setVisible(saved.show_in_admin)
    setExampleInput({ input: '80', cached: '0', output: '20' })
  }

  function example() {
    setScenario({
      assistant: { volume: '1200', cost: '0.0024' }, guest_order: { volume: '6000', cost: '0.002' },
      stock_ocr: { volume: '120', cost: '0.0015' }, menu_image: { volume: '240', cost: '0.08' },
    })
    setMessage('Sample volumes and costs loaded. Your plan and feature settings are unchanged.')
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy || !valid || !changed) return
    setBusy(true); setError(''); setMessage('')
    try {
      const updated = await saveAIPricing({
        revision: saved.revision, rates, included: credits, overage_rates_minor: extra,
        margins_bps: margins, usd_ils_x10000: fx, show_in_admin: visible,
      })
      setSaved(updated); setSettings(fields(updated)); setOffers(planFields(updated))
      setMessage('Saved revision ' + updated.revision + '. No charges were made.')
    } catch (e) {
      setError(e instanceof Error && e.message.includes('pricing changed') ? 'Someone else saved a newer revision. Reload it before editing.' : 'Pricing could not be saved. Check the values and try again.')
    } finally { setBusy(false) }
  }

  return <form noValidate onSubmit={save} onChange={() => setMessage('')}>
    <fieldset disabled={busy} className="min-w-0 space-y-5">
      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Monthly Foody tokens per restaurant</h2>
          {saved.revision > 0 && <button type="button" className="btn-secondary" onClick={() => loadGrid(saved.suggested)}>Load suggested pricing</button>}
        </div>
        {saved.revision === 0 && <p className="mt-2 font-medium">Suggested pricing · Save to start the simulation.</p>}
        <p className="mt-2 text-[var(--fg-muted)]">Bundles and trials use their own rates. Standalone modules combine allowances and use the lowest extra token price. Annual plans also reset monthly.</p>
        <div className="my-4 flex flex-wrap items-center gap-3 rounded-lg bg-[var(--surface-2)] p-3">
          <label className="flex flex-wrap items-center gap-2 font-medium">ILS per USD
            <input type="number" min="0.0001" max={100} step="0.0001" required className={input + ' max-w-28'}
              value={exchange} onChange={e => setExchange(e.target.value)} />
          </label>
          <p className="flex-1 basis-56 text-xs text-[var(--fg-muted)]">The saved rate converts all measured provider costs. A zero extra price keeps overage free and uses {ils.format(saved.free_token_minor / 100)} as the token value for conversion.</p>
        </div>
        <div className="hidden gap-3 pb-2 text-xs font-medium text-[var(--fg-muted)] lg:grid lg:grid-cols-[1.5fr_1fr_1fr_1fr_1fr]">
          <span>Subscription</span><span>Included tokens</span><span>₪ / extra token</span><span>Gross margin (%)</span><span>API budget at quota</span>
        </div>
        {saved.plans.map(({ key, name }) => {
          const offer = offers[key]
          const budget = credits[key] * (extra[key] || saved.free_token_minor) / 100 * (1 - margins[key] / 10000)
          return <div key={key} className="grid grid-cols-2 items-center gap-3 border-t border-[var(--line)] py-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1fr]">
            <strong className="col-span-2 font-medium lg:col-span-1">{name}</strong>
            <label><span className="text-xs lg:hidden">Included tokens</span>
              <input type="number" inputMode="numeric" required min={0} step={1} max={100000000} className={input}
                aria-label={name + ' included tokens'} value={offer.included}
                onChange={e => setOffers({ ...offers, [key]: { ...offer, included: e.target.value } })} />
            </label>
            <label><span className="text-xs lg:hidden">₪ / extra token</span>
              <input type="number" inputMode="decimal" required min={0} step="0.01" max={999.99} className={input}
                aria-label={name + ' extra token price'} value={offer.extra}
                onChange={e => setOffers({ ...offers, [key]: { ...offer, extra: e.target.value } })} />
            </label>
            <label><span className="text-xs lg:hidden">Gross margin (%)</span>
              <input type="number" min={0} max={99} required step="0.01" className={input} aria-label={name + ' gross margin'}
                value={offer.margin} onChange={e => setOffers({ ...offers, [key]: { ...offer, margin: e.target.value } })} />
            </label>
            <div><span className="block text-xs lg:hidden">API budget at quota</span>{Number.isFinite(budget + extra[key]) ? ils.format(budget) : '—'}</div>
          </div>
        })}
        <p className="mt-2 text-xs text-[var(--fg-muted)]">The budget assumes every feature uses the plan margin. One token covers its reference price × (1 − gross margin) in API costs.</p>
      </section>

      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">OpenAI call calculator</h2>
          <label className="flex flex-wrap items-center gap-2">Preview plan
            <select className={input + ' sm:w-auto'} value={plan} onChange={e => setPlan(e.target.value)}>
              {saved.plans.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}
            </select>
          </label>
        </div>
        <p className="mt-2 text-[var(--fg-muted)]">Foody AI · {model.model} · USD per million tokens. Input includes cached tokens. This text example runs locally without calling OpenAI.</p>
        <div className="my-4 grid gap-3 sm:grid-cols-3">
          {([
            ['input', 'Input tokens', model.input_nano_usd], ['cached', 'Cached input', model.cached_nano_usd], ['output', 'Output tokens', model.output_nano_usd],
          ] as const).map(([key, label, rate]) => <label key={key} className="space-y-1">
            <span className="flex justify-between gap-2">{label}<span className="text-[var(--fg-muted)]">{usd.format(rate / 1000)}</span></span>
            <input className={input} aria-label={label} type="number" min={0} max={key === 'cached' ? inputCount : 100000000} step={1}
              value={exampleInput[key]} onChange={e => setExampleInput({ ...exampleInput, [key]: e.target.value })} />
          </label>)}
        </div>
        {valid && Number.isFinite(sampleUSD) ? <div className="rounded-lg bg-[var(--surface-2)] p-4">
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-live="polite">
            {[
              ['OpenAI cost', usd.format(sampleUSD)], ['Cost in ILS', unitCost.format(sampleILS)],
              ['Target margin', rates.assistant.mode === 'free' ? 'Exempt' : tokens.format(target('assistant') / 100) + '%'],
              ['Foody tokens per call', tokens.format(sampleTokens)],
            ].map(([label, value]) => <div key={label}><dt className="text-xs">{label}</dt><dd className="break-words text-lg font-semibold">{value}</dd></div>)}
          </dl>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
            <p className="text-xs">Cost in ILS ÷ (1 − gross margin) ÷ {ils.format(reference)} per token. Fractions accumulate across calls.</p>
            <button type="button" className="btn-secondary" onClick={() => setScenario({ ...scenario,
              assistant: { volume: Number(scenario.assistant?.volume) > 0 ? scenario.assistant.volume : '1', cost: String(sampleUSD) },
            })}>Use for Foody AI</button>
          </div>
        </div> : <p role="alert">Check the pricing and token counts. Cached input cannot exceed total input.</p>}
      </section>

      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Feature rates · {saved.plans.find(p => p.key === plan)?.name}</h2>
          <button className="btn-secondary" type="button" onClick={example}>Try example</button>
        </div>
        <p className="my-3 max-w-3xl text-[var(--fg-muted)]">Each feature uses the plan margin by default. Custom margins and exemptions apply across all plans. Only Foody-funded calls count. One action may require several calls.</p>
        <div className="mb-4 rounded-lg bg-[var(--surface-2)] p-4">
          <p className="text-xs text-[var(--fg-muted)]">Calls and average costs are local scenario inputs. The balance subtracts all monthly API costs from the estimated overage and excludes subscription revenue.</p>
          {valid && Number.isFinite(net + api) ? <dl aria-live="polite" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {[
              ['Tokens used', tokens.format(used)], ['Included tokens', tokens.format(credits[plan])], ['Extra tokens', tokens.format(excess)],
              ['Overage before VAT', ils.format(net)], ['API cost', unitCost.format(api)], ['Balance', ils.format(net - api)],
            ].map(([name, value]) => <div key={name}><dt className="text-xs">{name}</dt><dd className="break-words text-lg font-semibold">{value}</dd></div>)}
          </dl> : <p role="alert">Check the pricing and example costs.</p>}
        </div>
        <div className={grid + ' hidden pb-2 text-xs font-medium text-[var(--fg-muted)] xl:grid'}>
          <div>Feature</div><div>Pricing</div><div>Margin (%)</div><div>Calls</div><div>USD / call</div><div className="text-right">Foody tokens</div>
        </div>
        {lines.map(({ code, row, subtotal }) => {
          const name = features[code] ?? code
          const rule = settings[code]
          const update = (change: Partial<typeof row>) => setScenario({ ...scenario, [code]: { ...row, ...change } })
          return <div key={code} className={grid + ' border-t border-[var(--line)] py-3'}>
            <div className="font-medium">{name}</div>
            <label><span className="text-xs xl:hidden">Pricing</span>
              <select aria-label={name + ' pricing'} className={input} value={rule.mode} onChange={e => {
                const mode = e.target.value as Mode
                setSettings({ ...settings, [code]: { mode, margin: mode === 'custom' ? offers[plan].margin : '0' } })
              }}>
                <option value="plan">Plan</option><option value="custom">Custom</option><option value="free">Exempt</option>
              </select>
            </label>
            {rule.mode === 'custom' ? <label><span className="text-xs xl:hidden">Margin (%)</span>
              <input type="number" min={0} max={99} step="0.01" required className={input} aria-label={name + ' margin'} value={rule.margin}
                onChange={e => setSettings({ ...settings, [code]: { ...rule, margin: e.target.value } })} />
            </label> : <span>{rule.mode === 'free' || !Number.isFinite(margins[plan]) ? '—' : tokens.format(margins[plan] / 100) + '%'}</span>}
            <label><span className="text-xs xl:hidden">Calls</span>
              <input aria-label={name + ' calls'} type="number" min={0} max={100000000} step={1} className={input} value={row.volume} onChange={e => update({ volume: e.target.value })} />
            </label>
            <label><span className="text-xs xl:hidden">USD / call</span>
              <input aria-label={name + ' API cost'} type="number" min={0} max={1000} step="0.000000001" className={input} value={row.cost} onChange={e => update({ cost: e.target.value })} />
            </label>
            <strong className="break-words text-right"><span className="block text-xs font-normal xl:hidden">Foody tokens</span>{Number.isFinite(subtotal) ? tokens.format(subtotal) : '—'}</strong>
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
          {!valid ? <p role="alert">Check the exchange rate, quotas, prices and margins (0–99%).</p>
            : error ? <p role="alert">{error} <button className="underline" type="button" onClick={reload}>Reload saved rates</button></p>
              : <p role="status">{message || (changed ? 'Unsaved changes' : 'Revision ' + saved.revision)}</p>}
        </div>
        <button type="button" className="btn-secondary" onClick={reset}>Reset</button>
        <button className="btn-primary" type="submit" disabled={!changed || !valid || busy}>{busy ? 'Saving…' : 'Save pricing'}</button>
      </div>
    </fieldset>
  </form>
}
