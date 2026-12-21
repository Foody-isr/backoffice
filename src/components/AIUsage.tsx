'use client'

import { useEffect, useState } from 'react'
import { getAIUsage, type AIUsageRow, type AIUsageReport } from '@/lib/api'

import { extraMargin, features, tokens, ils } from '@/lib/ai-pricing'

const providers: Record<string, string> = { openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google', aws: 'AWS' }
const number = new Intl.NumberFormat('en-US')
const unitCost = new Intl.NumberFormat('en-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 9 })
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 7 })

function sum(rows: AIUsageRow[], field: 'calls' | 'unpriced_calls' | 'cost_nano_usd' | 'input_tokens' | 'output_tokens') {
  return rows.reduce((total, row) => total + row[field], 0)
}

function amount(rows: AIUsageRow[]) {
  return rows.length && rows.every(row => row.calls === row.unpriced_calls)
    ? '—' : usd.format(sum(rows, 'cost_nano_usd') / 1e9)
}

function units(row: AIUsageRow) {
  const measurements: [number, string][] = [
    [row.input_tokens, 'input tokens'], [row.output_tokens, 'output tokens'], [row.cached_tokens, 'cache reads'],
    [row.cache_write_tokens, 'cache writes'], [row.image_input_tokens, 'image input tokens'],
    [row.audio_millis / 1000, 's audio'], [row.images, 'images'], [row.searches, 'web searches'],
    [row.characters, 'characters'], [row.pages, 'pages'], [row.failed_calls, 'failed'], [row.unpriced_calls, 'unpriced'],
  ]
  return measurements.filter(([n]) => n > 0).map(([n, label]) => number.format(n) + ' ' + label).join(' · ')
}

function Breakdown({ rows }: { rows: AIUsageRow[] }) {
  return <ul className="divide-y divide-[var(--line)]">
    {rows.map(row => <li key={[row.feature, row.provider, row.payer, row.model, row.rate_version].join('/')}
      className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 py-3 text-sm">
      <div className="min-w-0 break-words">
        <strong className="font-medium">{features[row.feature] ?? row.feature}</strong>
        <p className="text-xs text-[var(--fg-muted)]">{providers[row.provider] ?? row.provider} · {row.model} · {row.payer === 'foody' ? 'Foody' : 'Restaurant'} account</p>
      </div>
      <div className="text-right">
        <div className="font-semibold">{amount([row])}</div>
        {row.foody_tokens != null && <div className="text-xs">{tokens.format(row.foody_tokens)} Foody tokens</div>}
        <div className="text-xs text-[var(--fg-muted)]">{number.format(row.calls)} {row.calls === 1 ? 'call' : 'calls'}</div>
      </div>
      <div className="col-span-2 text-xs text-[var(--fg-muted)]">{units(row)} · Rates {row.rate_version}</div>
    </li>)}
  </ul>
}

function ByRestaurant({ rows }: { rows: AIUsageRow[] }) {
  const [search, setSearch] = useState('')
  const grouped = new Map<number, AIUsageRow[]>()
  for (const row of rows) {
    const group = grouped.get(row.restaurant_id)
    if (group) group.push(row)
    else grouped.set(row.restaurant_id, [row])
  }
  const entries = Array.from(grouped, ([id, lines]) => ({
    id, lines, cost: sum(lines, 'cost_nano_usd'),
    name: id === 0 ? 'Foody platform' : (lines[0].restaurant_name || 'Restaurant') + ' · #' + id,
  })).sort((a, b) => b.cost - a.cost).filter(entry => entry.name.toLowerCase().includes(search.trim().toLowerCase()))

  return <div>
    <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
      <h3 className="font-semibold">Usage by restaurant</h3>
      <input type="search" className="min-h-10 w-full rounded-lg border border-[var(--line-strong)] px-3 sm:w-64"
        aria-label="Find a restaurant" placeholder="Find by name or ID" value={search} onChange={e => setSearch(e.target.value)} />
    </div>
    {!entries.length && <p role="status">No matching restaurant.</p>}
    {entries.map(({ id, name, lines }) => <details className="border-t border-[var(--line)]" key={id}>
      <summary className="cursor-pointer py-3">
        <span className="float-right ms-3 font-semibold">{amount(lines)}</span>
        <span className="break-words font-medium">{name}</span>
        <span className="mt-1 block text-xs text-[var(--fg-muted)]">
          Foody {amount(lines.filter(r => r.payer === 'foody'))}
          {!!id && <> · Restaurant {amount(lines.filter(r => r.payer === 'restaurant'))}</>}
          {' · '}{number.format(sum(lines, 'calls'))} calls
          {sum(lines, 'unpriced_calls') > 0 && <span className="text-[var(--warning-500)]"> · {sum(lines, 'unpriced_calls')} unpriced</span>}
        </span>
      </summary>
      <div className="mb-3 rounded-lg bg-[var(--surface-2)] px-4"><Breakdown rows={lines} /></div>
    </details>)}
  </div>
}

/** Read-only provider costs for the platform or one restaurant. */
export default function AIUsage({ restaurantId }: { restaurantId?: number }) {
  const current = new Date().toISOString().slice(0, 7)
  const [month, setMonth] = useState(current)
  const [attempt, setAttempt] = useState(0)
  const [data, setData] = useState<{ request: string, report: AIUsageReport | null }>()
  const request = [restaurantId, month, attempt].join('/')
  const report = data?.request === request ? data.report : undefined
  const rows = report && report.rows
  const simulation = report?.simulation
  const foody = rows?.filter(row => row.payer === 'foody') ?? []
  const fx = simulation ? simulation.usd_ils_x10000 / 10000 : NaN
  const providerCost = fx > 0 && fx <= 100 && foody.length && !sum(foody, 'unpriced_calls')
    ? sum(foody, 'cost_nano_usd') * fx / 1e9 : NaN
  const average = simulation?.used ? providerCost / simulation.used : NaN
  useEffect(() => {
    const controller = new AbortController()
    getAIUsage(month, controller.signal, restaurantId).then(result => {
      if (!controller.signal.aborted) setData({ request, report: result })
    }).catch(() => {
      if (!controller.signal.aborted) setData({ request, report: null })
    })
    return () => controller.abort()
  }, [restaurantId, month, request])

  return <section aria-label="AI usage" className="min-w-0 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 text-sm tabular-nums sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">AI usage and costs</h2>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex flex-wrap items-center gap-2">Month (UTC)
          <input type="month" className="min-h-11 rounded-lg border border-[var(--line-strong)] px-3" max={current} value={month}
            onChange={e => { if (e.target.value && e.target.validity.valid) setMonth(e.target.value) }} />
        </label>
        <button type="button" className="btn-secondary" onClick={() => setAttempt(v => v + 1)}>{rows === null ? 'Retry' : 'Refresh'}</button>
      </div>
    </div>
    <p className="mt-2 text-[var(--fg-muted)]">Measured usage at public USD rates before discounts and free allowances. No additional Foody charge. One action can use several provider calls.</p>
    {report?.simulation_unavailable && <p role="alert">Foody token estimate unavailable. Refresh to retry.</p>}
    {simulation && <div className="my-4 rounded-lg bg-[var(--surface-2)] p-4">
      <h3 className="font-semibold">Monthly Foody tokens · simulation</h3>
      <p className="mt-1 text-xs text-[var(--fg-muted)]">Current plan and rates · revision {simulation.revision}. Only usage on Foody’s account counts. No charge.</p>
      <dl className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['Included', tokens.format(simulation.included)], ['Used', tokens.format(simulation.used)],
          ['Remaining', tokens.format(simulation.remaining)], ['Overage before VAT', ils.format(simulation.overage_minor / 100)],
        ].map(([label, amount]) => <div key={label}><dt className="text-xs">{label}</dt><dd className="font-semibold">{amount}</dd></div>)}
      </dl>
      <p className="mt-3 text-xs">Extra tokens · {tokens.format(simulation.overage_tokens)} × {ils.format(simulation.extra_token_minor / 100)} = {ils.format(simulation.overage_minor / 100)} before VAT</p>
      {foody.length > 0 && <div className="my-3 space-y-2 border-t border-[var(--line)] pt-3 text-xs">
        <p className="font-medium">Saved conversion rate · {tokens.format(fx)} ₪ per USD</p>
        {Number.isFinite(providerCost) ? <>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['Foody API cost', unitCost.format(providerCost)],
              ['Average cost / token', Number.isFinite(average) ? unitCost.format(average) : '—'],
              ['Estimated extra margin', extraMargin(simulation.extra_token_minor, average)],
              ['Overage less API cost', ils.format(simulation.overage_minor / 100 - providerCost)],
            ].map(([label, amount]) => <div key={label}><dt>{label}</dt><dd className="break-words font-semibold">{amount}</dd></div>)}
          </dl>
          <p className="text-[var(--fg-muted)]">Estimated margin per extra token uses this month’s average cost. The balance excludes subscription revenue.</p>
        </> : <p>Margin unavailable because some calls have no known cost. Token totals exclude those calls.</p>}
      </div>}
      {Object.entries(simulation.lines).map(([name, line]) => <div key={name} className="mt-2 flex flex-wrap justify-between gap-2 border-t border-[var(--line)] pt-2 text-xs">
        <span>{features[name] ?? name} · {number.format(line.calls)} calls · {line.calls === line.unpriced_calls ? '—' : unitCost.format(line.cost_nano_usd * fx / 1e9)}
          {line.margin_bps != null && <> · {tokens.format(line.margin_bps / 100)}% margin</>}
        </span>
        <span>{line.free ? 'Exempt' : line.calls === line.unpriced_calls ? '—' : tokens.format(line.credits) + ' Foody tokens'}</span>
      </div>)}
    </div>}
    {rows === undefined ? <p role="status" className="mt-4">Loading usage…</p>
      : rows === null ? <p role="alert" className="mt-4">Could not load AI usage. Retry to update the report.</p>
      : !rows.length ? <p role="status" className="mt-4">No provider calls recorded this month.</p>
      : <>
        <dl className="my-5 grid grid-cols-2 gap-4 border-y border-[var(--line)] py-4 md:grid-cols-4">
          {[
            ['Foody account', amount(rows.filter(row => row.payer === 'foody'))],
            [restaurantId ? 'Restaurant account' : 'Restaurant accounts', amount(rows.filter(row => row.payer === 'restaurant'))],
            ['Provider calls', number.format(sum(rows, 'calls'))],
            ['Provider tokens', number.format(sum(rows, 'input_tokens') + sum(rows, 'output_tokens'))],
          ].map(([label, value]) => <div key={label}>
            <dt className="text-xs text-[var(--fg-muted)]">{label}</dt>
            <dd className="mt-1 break-words text-xl font-semibold">{value}</dd>
          </div>)}
        </dl>
        {sum(rows, 'unpriced_calls') > 0 && <p className="mb-3 text-[var(--warning-500)]" role="status">Calls excluded from cost totals due to missing usage or rates · {number.format(sum(rows, 'unpriced_calls'))}</p>}
        {restaurantId === undefined ? <ByRestaurant rows={rows} /> : <Breakdown rows={rows} />}
      </>}
  </section>
}
