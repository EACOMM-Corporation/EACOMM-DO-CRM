// Overview page (UI component): welcome card with the optional Workspace ID, headline figures,
// billed-vs-collected chart, pipeline ring with the deals closing next, and "Needs attention".
// Everything is computed from records the Dashboard already loaded; nothing is written here.
// Exports DashboardOverview (default) and BillingChart (also used on the Reports page).
import { useEffect, useId, useRef, useState } from 'react'
import { Users, BriefcaseBusiness, Wallet, Receipt, Plus, ArrowRight, Check, IdCard } from 'lucide-react'
import WorkspaceId from './WorkspaceId.jsx'
import { SkeletonBlock } from './ui.jsx'
import { formatWinRate } from './workspaceAnalytics.js'
import { calendarDay, useWorkspaceDay } from './workspaceDates.js'
import { attentionItems, plural } from './attention.js'
import { invoiceAmount, manilaToday } from '../lib/format.js'
import { dayString } from '../lib/period.js'
import styles from './DashboardOverview.module.css'

const MAX_VISIBLE_DEALS = 6
const STAGE_COLORS = {
  Lead: 'var(--stage-lead)',
  Qualified: 'var(--stage-qualified)',
  'Proposal Sent': 'var(--stage-proposal)',
  'Closed Won': 'var(--stage-won)',
  'Closed Lost': 'var(--stage-lost)',
}
const STAGE_TONE = { Lead: 'neutral', Qualified: 'positive', 'Proposal Sent': 'positive', 'Closed Won': 'complete', 'Closed Lost': 'alert' }
// Welcome-card lines: mostly brand greens, with one fine red line as in the logo's rings.
const WAVES = [
  { color: '#2f6529', opacity: 0.32, width: 1.5 },
  { color: '#40a028', opacity: 0.42, width: 1.8 },
  { color: '#d80000', opacity: 0.26, width: 1.2 },
  { color: '#2f6529', opacity: 0.22, width: 1.3 },
  { color: '#6e9465', opacity: 0.3, width: 1.3 },
  { color: '#2f6529', opacity: 0.14, width: 1.1 },
]
const whole = value => Math.round(value).toLocaleString('en-PH')
const numeric = value => (Number.isFinite(Number(value)) ? Number(value) : 0)

/* Figures ease from their previous value to the new one, so a change is noticed without being loud. */
function CountUp({ value, format }) {
  const target = numeric(value)
  const [reduceMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [shown, setShown] = useState(0)
  const from = useRef(0)

  useEffect(() => {
    if (reduceMotion) return
    const start = performance.now()
    const origin = from.current
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - start) / 900)
      const next = t === 1 ? target : origin + (target - origin) * (1 - Math.pow(1 - t, 3))
      from.current = next
      setShown(next)
      if (t < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [target, reduceMotion])

  return format(reduceMotion ? target : shown)
}

/* ---------- Billed vs collected, by month ---------- */

const monthKey = value => {
  if (value == null || value === '') return null
  if (typeof value === 'string' && /^\d{4}-\d{2}/.test(value)) return value.slice(0, 7)
  const date = value?.toDate?.() ?? new Date(value)
  return Number.isFinite(date.getTime()) ? manilaToday(date).slice(0, 7) : null
}

/** The last `count` months up to this one (Manila), oldest first: { key: 'YYYY-MM', short, long }. */
function lastMonths(count) {
  const [year, month] = manilaToday().split('-').map(Number)
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(Date.UTC(year, month - 1 - (count - 1 - i), 1))
    return {
      key: date.toISOString().slice(0, 7),
      short: date.toLocaleDateString('en-PH', { month: 'short', timeZone: 'UTC' }),
      long: date.toLocaleDateString('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    }
  })
}

/**
 * Chart bars for a reporting period: each day of this month ('month'), each month of this year
 * ('ytd'), or every month since the first statement ('all', at least 6). Keys are 'YYYY-MM-DD'
 * for days and 'YYYY-MM' for months.
 */
function periodBuckets(period, invoices) {
  const today = manilaToday()
  const [year, month, day] = today.split('-').map(Number)
  if (period === 'month') {
    return Array.from({ length: day }, (_, i) => {
      const date = new Date(Date.UTC(year, month - 1, i + 1))
      return { key: date.toISOString().slice(0, 10), short: String(i + 1), long: date.toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) }
    })
  }
  if (period === 'ytd') return lastMonths(month)
  const first = invoices.map(invoice => monthKey(invoice.issue_date)).filter(Boolean).sort()[0]
  const count = first ? (year - Number(first.slice(0, 4))) * 12 + month - Number(first.slice(5, 7)) + 1 : 6
  const months = lastMonths(Math.max(6, count))
  // Past a year, month labels carry the year ('Jan 26').
  return months.length > 12 ? months.map(m => ({ ...m, short: `${m.short} ${m.key.slice(2, 4)}` })) : months
}

const PERIOD_SPAN = { ytd: 'this year', month: 'this month', all: 'since the first statement' }

const niceMax = value => {
  if (value <= 0) return 1
  const step = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 2.5, 5, 10].map(m => m * step).find(m => m >= value) ?? value
}

const compactPeso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', notation: 'compact', maximumFractionDigits: 1 })

/**
 * Bar chart of amounts billed (by issue date) and collected (by paid date). Cancelled statements
 * are left out. With a period it covers that period (days of this month, months of this year, or
 * every month since the first statement); without one, the last 6 or 12 months.
 * @param {object} props
 * @param {object[]} props.invoices  Billing statements with amounts already in PHP.
 * @param {(value: number) => string} props.formatMoney
 * @param {'ytd'|'month'|'all'} [props.period]
 */
export function BillingChart({ invoices, formatMoney, period }) {
  const [span, setSpan] = useState(6)
  const [hover, setHover] = useState(null)
  const titleId = useId()
  const months = period ? periodBuckets(period, invoices) : lastMonths(span)
  const keyOf = period === 'month' ? dayString : monthKey
  const spanText = period ? PERIOD_SPAN[period] : `in the last ${span} months`
  // Many bars: label every few, so the labels do not run together.
  const labelStep = Math.ceil(months.length / 12)
  const totals = Object.fromEntries(months.map(m => [m.key, { billed: 0, collected: 0 }]))

  for (const invoice of invoices) {
    const status = String(invoice.status ?? '').toLowerCase()
    if (status === 'void' || status === 'cancelled') continue
    const amount = invoiceAmount(invoice)
    const issued = keyOf(invoice.issue_date)
    if (totals[issued]) totals[issued].billed += amount
    const paid = status === 'paid' ? keyOf(invoice.paid_at) ?? issued : null
    if (totals[paid]) totals[paid].collected += amount
  }

  const series = months.map(m => ({ ...m, ...totals[m.key] }))
  const collected = series.reduce((sum, m) => sum + m.collected, 0)
  const billed = series.reduce((sum, m) => sum + m.billed, 0)
  const max = niceMax(Math.max(...series.flatMap(m => [m.billed, m.collected])))
  const ticks = [1, .75, .5, .25, 0].map(f => max * f)

  return (
    <section className={`${styles.card} ${styles.chartCard}`} aria-labelledby={titleId}>
      <header className={styles.cardHeader}>
        <div>
          <h2 id={titleId}>Billing insights</h2>
          <p className={styles.bigFigure}>{formatMoney(collected)} <span>collected</span></p>
          <p className={styles.cardSub}>{formatMoney(billed)} billed {spanText}</p>
        </div>
        {!period && (
          <div className={styles.segmented} role="group" aria-label="Chart period">
            {[6, 12].map(n => <button key={n} type="button" aria-pressed={span === n} onClick={() => setSpan(n)}>{n} months</button>)}
          </div>
        )}
      </header>

      <div className={styles.legend} aria-hidden="true">
        <span><i className={styles.billedDot} />Billed</span>
        <span><i className={styles.collectedDot} />Collected</span>
      </div>

      {billed === 0 && collected === 0 && (
        <p className={styles.chartEmpty}>No billing statements were issued or paid {spanText}. Bars appear here once billing starts.</p>
      )}
      <div className={styles.chart} data-empty={(billed === 0 && collected === 0) || undefined}>
        <div className={styles.axis} aria-hidden="true">
          {ticks.map(t => <span key={t} style={{ bottom: `calc(26px + (100% - 26px) * ${t / max})` }}>{compactPeso.format(t)}</span>)}
        </div>
        <div className={styles.plot}>
          {ticks.map(t => <span key={t} className={styles.gridline} style={{ bottom: `calc(26px + (100% - 26px) * ${t / max})` }} aria-hidden="true" />)}
          {series.map((m, i) => (
            <div key={m.key} className={styles.month} data-active={hover === i || undefined} tabIndex={0}
              aria-label={`${m.long}: billed ${formatMoney(m.billed)}, collected ${formatMoney(m.collected)}`}
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
              <div className={styles.bars}>
                <span className={styles.billedBar} style={{ height: `${(m.billed / max) * 100}%` }} />
                <span className={styles.collectedBar} style={{ height: `${(m.collected / max) * 100}%` }} />
              </div>
              <span className={styles.monthLabel}>{i % labelStep === 0 ? m.short : ''}</span>
              {hover === i && (
                <div className={styles.tooltip} role="presentation" data-edge={i < 2 ? 'start' : i > series.length - 3 ? 'end' : undefined}>
                  <b>{m.long}</b>
                  <span><i className={styles.billedDot} />Billed <strong>{formatMoney(m.billed)}</strong></span>
                  <span><i className={styles.collectedDot} />Collected <strong>{formatMoney(m.collected)}</strong></span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ---------- Pipeline breakdown ring ---------- */

/** Donut chart of deal value per stage; clicking a stage filters the deal list beside it. */
function PipelineRing({ stageSummary, selected, onSelect, formatMoney, totalDeals }) {
  const [hover, setHover] = useState(null)
  const titleId = useId()
  const total = stageSummary.reduce((sum, s) => sum + Math.max(0, s.value), 0)
  const focus = hover ?? selected
  const focusStage = stageSummary.find(s => s.stage === focus)
  const radius = 70
  const circumference = 2 * Math.PI * radius
  const gap = total > 0 && stageSummary.filter(s => s.value > 0).length > 1 ? 3 : 0
  const segments = total > 0 ? stageSummary.reduce((list, s) => {
    const start = list.length ? list[list.length - 1].end : 0
    const length = (Math.max(0, s.value) / total) * circumference
    return [...list, { stage: s.stage, start, length, end: start + length }]
  }, []).filter(s => s.length > 0) : []

  return (
    <section className={`${styles.card} ${styles.ringCard}`} aria-labelledby={titleId}>
      <header className={styles.cardHeader}>
        <div>
          <h2 id={titleId}>Pipeline breakdown</h2>
          <p className={styles.cardSub}>Deal value by stage · select one to filter deals</p>
        </div>
      </header>

      <div className={styles.ringWrap}>
        <svg className={styles.ring} viewBox="0 0 180 180" aria-hidden="true">
          <circle cx="90" cy="90" r={radius} fill="none" stroke="var(--soft)" strokeWidth="18" />
          {segments.map(s => {
            const dash = Math.max(0, s.length - gap)
            return (
              <circle key={s.stage} cx="90" cy="90" r={radius} fill="none" stroke={STAGE_COLORS[s.stage]}
                strokeWidth={focus === s.stage ? 22 : 18} strokeDasharray={`${dash} ${circumference - dash}`} strokeDashoffset={-s.start}
                opacity={focus && focus !== s.stage ? .35 : 1} className={styles.segment}
                onMouseEnter={() => setHover(s.stage)} onMouseLeave={() => setHover(null)} onClick={() => onSelect(selected === s.stage ? null : s.stage)} />
            )
          })}
        </svg>
        <div className={styles.ringCenter}>
          <small>{focusStage ? focusStage.stage : 'All stages'}</small>
          <strong>{compactPeso.format(focusStage ? focusStage.value : total)}</strong>
          <span>{focusStage ? focusStage.records.length : totalDeals} {(focusStage ? focusStage.records.length : totalDeals) === 1 ? 'deal' : 'deals'}</span>
        </div>
      </div>

      <div className={styles.ringLegend} role="group" aria-label="Filter deals by stage">
        {stageSummary.map(s => (
          <button key={s.stage} type="button" aria-pressed={selected === s.stage}
            onMouseEnter={() => setHover(s.stage)} onMouseLeave={() => setHover(null)}
            onClick={() => onSelect(selected === s.stage ? null : s.stage)}>
            <i style={{ background: STAGE_COLORS[s.stage] }} aria-hidden="true" />
            <span>{s.stage}</span>
            <small>{s.records.length}</small>
            <b>{formatMoney(s.value)}</b>
          </button>
        ))}
      </div>
    </section>
  )
}

/* ---------- Needs attention ---------- */

const MAX_ATTENTION = 6
const ID_CARD_KEY = 'eacomm-crm:show-id-card'

/* ---------- Page ---------- */

/**
 * The Overview page.
 * @param {object} props
 * @param {string} props.displayName
 * @param {string} props.roleLabel
 * @param {string} [props.photo]      Profile photo data URL.
 * @param {string[]} props.stages     Pipeline stages in order.
 * @param {{ clientCount: number, deals: object[], invoices: object[], milestones?: object[] }} props.data  Amounts in PHP.
 * @param {ReturnType<typeof import('./workspaceAnalytics.js').buildWorkspaceAnalytics>} props.analytics
 * @param {'loading'|'ready'|'error'} props.sourceStatus  Skeletons are shown until 'ready'.
 * @param {(value: number) => string} props.formatMoney
 * @param {(value: any) => string} props.formatDate
 * @param {string} props.todayLabel   "Monday, December 7, 2026".
 * @param {(page: string) => void} props.onNavigate
 * @param {() => void} props.onAddDeal
 * @param {(deal: object) => void} props.onOpenDeal
 */
export default function DashboardOverview({ displayName, roleLabel, photo, stages, data, analytics, period, periodControl, periodName, sourceStatus, formatMoney, formatDate, todayLabel, onNavigate, onAddDeal, onOpenDeal }) {
  const [selectedStage, setSelectedStage] = useState(null)
  const today = useWorkspaceDay()
  // The ID card is decoration, so it is off unless someone turns it on (remembered per browser).
  const [showIdCard, setShowIdCard] = useState(() => { try { return window.localStorage.getItem(ID_CARD_KEY) === 'on' } catch { return false } })
  function toggleIdCard() {
    const next = !showIdCard
    setShowIdCard(next)
    try { window.localStorage.setItem(ID_CARD_KEY, next ? 'on' : 'off') } catch { /* storage unavailable */ }
  }
  const dealsTitleId = useId()
  const attentionTitleId = useId()
  const ready = sourceStatus === 'ready'

  // deals, analytics and the chart cover the chosen period; Needs attention uses every record.
  const { clientCount, deals, allDeals = deals, invoices, milestones = [] } = data
  const { pipeline, billing } = analytics
  const metrics = [
    { name: 'Active clients', icon: Users, raw: clientCount, format: whole, note: 'Companies on record', page: 'Clients & Contacts' },
    { name: 'Open deals', icon: BriefcaseBusiness, raw: pipeline.openCount, format: whole, note: pipeline.winRate === null ? 'No closed deals yet' : `${formatWinRate(pipeline.winRate)} win rate`, tone: pipeline.winRate === null ? undefined : 'good', page: 'Sales Pipeline' },
    { name: 'Open pipeline', icon: Wallet, raw: pipeline.openValue, format: formatMoney, note: `${formatMoney(pipeline.weightedValue)} weighted`, page: 'Sales Pipeline' },
    { name: 'Outstanding', icon: Receipt, raw: billing.outstanding, format: formatMoney, note: billing.overdueCount ? `${billing.overdueCount} delayed` : 'Nothing delayed', tone: billing.overdueCount ? 'alert' : 'good', page: 'Billing Statements' },
  ]

  const stageSummary = stages.map(stage => {
    const records = deals.filter(deal => deal.stage === stage)
    return { stage, records, value: records.reduce((sum, deal) => sum + numeric(deal.value), 0) }
  })
  const selectedDeals = selectedStage === null ? deals : stageSummary.find(s => s.stage === selectedStage)?.records ?? []
  const orderedDeals = selectedDeals
    .map(deal => ({ deal, day: calendarDay(deal.expected_close) }))
    .sort((a, b) => (a.day ?? Number.MAX_SAFE_INTEGER) - (b.day ?? Number.MAX_SAFE_INTEGER))

  const attention = attentionItems({ deals: allDeals, invoices, milestones, today, formatMoney })

  return (
    <section className={styles.overview} aria-label="Dashboard overview">
      <header className={styles.welcome} data-compact={!showIdCard || undefined}>
        {/* Flowing lines in the logo's colours, sweeping up behind the ID card and fading out before the text. */}
        <svg className={styles.waves} viewBox="0 0 800 240" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
          {WAVES.map((wave, i) => (
            <path key={i} d={`M-40 ${250 + i * 14} C 180 ${230 - i * 6}, 360 ${120 + i * 12}, 560 ${90 + i * 10} S 760 ${-10 + i * 14}, 860 ${-30 + i * 16}`}
              fill="none" stroke={wave.color} strokeOpacity={wave.opacity} strokeWidth={wave.width} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        {/* Phones: the same lines redrawn to run edge to edge, from the left side up toward the ID card. */}
        <svg className={styles.wavesMobile} viewBox="0 0 400 160" preserveAspectRatio="none" aria-hidden="true">
          {WAVES.map((wave, i) => (
            <path key={i} d={`M0 ${118 + i * 7} C 110 ${126 + i * 5}, 230 ${70 + i * 9}, 400 ${18 + i * 13}`}
              fill="none" stroke={wave.color} strokeOpacity={wave.opacity} strokeWidth={wave.width} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        <button className={styles.idToggle} type="button" onClick={toggleIdCard} aria-pressed={showIdCard}
          aria-label={showIdCard ? 'Hide ID card' : 'Show ID card'} title={showIdCard ? 'Hide ID card' : 'Show ID card'}>
          <IdCard size={18} aria-hidden="true" />
        </button>
        <div className={styles.welcomeCopy}>
          <h1>Welcome back, {displayName}!</h1>
          <p>{todayLabel}</p>
          <div className={styles.welcomeActions}>
            {onAddDeal && <button className="primary" type="button" onClick={onAddDeal}><Plus size={16} aria-hidden="true" /> New deal</button>}
            <button className="outline" type="button" onClick={() => onNavigate('Reports')}>View reports</button>
          </div>
        </div>
        {showIdCard && (
          <div className={styles.badgeDock}>
            <WorkspaceId displayName={displayName} roleLabel={roleLabel} photo={photo} />
          </div>
        )}
      </header>

      {!ready ? (
        sourceStatus === 'error'
          ? <p className={styles.state} role="status">Workspace records could not be loaded.</p>
          : (
            <div className={styles.loading} role="status" aria-label="Loading workspace records">
              <div className={styles.metrics}>{[0, 1, 2, 3].map(i => <SkeletonBlock key={i} height={104} />)}</div>
              <div className={styles.row}><SkeletonBlock height={300} /><SkeletonBlock height={300} /></div>
            </div>
          )
      ) : (
        <>
          <div className={`${styles.row} ${styles.workRow}`}>
            <section className={`${styles.card} ${styles.attention}`} aria-labelledby={attentionTitleId}>
              <header className={styles.cardHeader}>
                <div>
                  <h2 id={attentionTitleId}>Needs attention</h2>
                  <p className={styles.cardSub}>{attention.length ? `${plural(attention.length, 'item')} waiting, most urgent first` : 'Delayed billing statements, milestones past their target date or ready to bill, and deals closing soon appear here'}</p>
                </div>
              </header>
              {attention.length === 0 ? (
                <p className={styles.allClear}><Check size={18} aria-hidden="true" /> Nothing needs attention. You are all caught up.</p>
              ) : (
                <ul className={styles.todo}>
                  {attention.slice(0, MAX_ATTENTION).map(item => (
                    <li key={item.key}>
                      <button type="button" className={styles.todoItem} data-tone={item.tone} onClick={() => (item.deal ? onOpenDeal?.(item.deal) : onNavigate('Billing Statements'))}>
                        <span className={styles.todoDot} aria-hidden="true" />
                        <span className={styles.queueCopy}><strong>{item.title}</strong><small>{item.detail}</small></span>
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {attention.length > MAX_ATTENTION && <p className={styles.more}>and {attention.length - MAX_ATTENTION} more</p>}
            </section>
            <section className={styles.card} aria-labelledby={dealsTitleId}>
              <header className={styles.cardHeader}>
                <div>
                  <h2 id={dealsTitleId}>{selectedStage ? `${selectedStage} deals` : 'Upcoming deals'}</h2>
                  <p className={styles.cardSub} role="status">
                    {selectedDeals.length} {selectedDeals.length === 1 ? 'deal' : 'deals'}, by expected close date
                    {selectedStage && <> · <button type="button" className={styles.linkButton} onClick={() => setSelectedStage(null)}>Show all</button></>}
                  </p>
                </div>
                <button className="outline" type="button" onClick={() => onNavigate('Sales Pipeline')}>Open board</button>
              </header>
              {selectedDeals.length === 0 ? (
                <p className={styles.empty}>{selectedStage ? 'No deals in this stage.' : 'Add a deal to start your pipeline.'}</p>
              ) : (
                <div className={styles.dealTable} role="table" aria-label="Deals">
                  <div className={styles.dealHead} role="row">
                    <span role="columnheader">Deal</span><span role="columnheader">Stage</span><span role="columnheader">Close date</span><span role="columnheader">Value</span>
                  </div>
                  {orderedDeals.slice(0, MAX_VISIBLE_DEALS).map(({ deal }) => (
                    <div key={deal.id} className={styles.dealRow} role="row" tabIndex={0} onClick={() => onOpenDeal?.(deal)} onKeyDown={event => event.key === 'Enter' && onOpenDeal?.(deal)} title="Open deal details">
                      <span role="cell"><b>{deal.title || 'Untitled deal'}</b><small>{deal.client_name || 'No linked client'}</small></span>
                      <span role="cell"><span className="pill" data-tone={STAGE_TONE[deal.stage] ?? 'neutral'}>{deal.stage || 'Lead'}</span></span>
                      <span role="cell" className={styles.muted}>{formatDate(deal.expected_close)}</span>
                      <span role="cell" className={styles.dealValue}>{formatMoney(numeric(deal.value))}</span>
                    </div>
                  ))}
                </div>
              )}
              {selectedDeals.length > MAX_VISIBLE_DEALS && <p className={styles.more}>Showing {MAX_VISIBLE_DEALS} of {selectedDeals.length} deals</p>}
            </section>

          </div>

          {periodControl && <div className={styles.periodBar}><span>Totals for</span>{periodControl}</div>}
          <div className={styles.metrics} role="group" aria-label={`Workspace totals, ${periodName ?? 'all time'}`}>
            {metrics.map(metric => {
              const Icon = metric.icon
              return (
                <button key={metric.name} className={styles.metric} type="button" onClick={() => onNavigate(metric.page)} aria-label={`${metric.name}. Open ${metric.page}`}>
                  <span className={styles.metricTop}>
                    <i aria-hidden="true"><Icon size={18} /></i>
                    {metric.name}
                    <ArrowRight className={styles.metricArrow} size={16} aria-hidden="true" />
                  </span>
                  <strong><CountUp value={metric.raw} format={metric.format} /></strong>
                  <small data-tone={metric.tone}>{metric.note}</small>
                </button>
              )
            })}
          </div>

          <div className={styles.row}>
            <BillingChart invoices={invoices} formatMoney={formatMoney} period={period} />
            <PipelineRing stageSummary={stageSummary} selected={selectedStage} onSelect={setSelectedStage} formatMoney={formatMoney} totalDeals={deals.length} />
          </div>

        </>
      )}
    </section>
  )
}
