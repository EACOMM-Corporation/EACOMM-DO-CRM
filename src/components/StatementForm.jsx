// "Create billing statement" form (UI component), shown in a modal. Picks a deal, its
// ready-to-bill milestones, whether the amounts are VAT inclusive or exclusive, and a due date; the parent issues the statement with
// services/billing.js createStatement. Exports the StatementForm component.
import { useState } from 'react'
import { addDays, daysBetween, DEFAULT_TERM_DAYS, termWords, vatBreakdown } from '../lib/statements.js'
import { currencyOf, formatAmount } from '../lib/currency.js'
import { Money } from './ui.jsx'
import { shareOf } from '../lib/milestoneSchedule.js'

/**
 * Issues a billing statement for one or more milestones of a closed-won deal that are
 * ready to bill. The due date starts 15 days after today and can be changed; the
 * statement's payment terms use the same number of days.
 * @param {object} props
 * @param {object[]} props.deals        Closed-won deals.
 * @param {(dealId: string) => object[]} props.readyMilestonesFor  A deal's milestones that are Ready to Invoice.
 * @param {string} props.today          'YYYY-MM-DD' in Manila.
 * @param {(value: any) => string} props.formatDate
 * @param {boolean} props.busy
 * @param {string} [props.error]
 * @param {(input: { dealId: string, milestoneIds: string[], dueDate: string, vatMode: 'inclusive'|'exclusive' }) => void} props.onSave
 * @param {() => void} props.onCancel
 * @param {string} [props.initialDealId]       Deal to preselect.
 * @param {string} [props.initialMilestoneId]  Milestone to preselect (only that one is ticked).
 */
export default function StatementForm({ deals, readyMilestonesFor, today, formatDate, busy, error, onSave, onCancel, initialDealId = '', initialMilestoneId = '' }) {
  const billable = deals.filter(deal => readyMilestonesFor(deal.id).length > 0)
  const [dealId, setDealId] = useState(initialDealId || (billable.length === 1 ? billable[0].id : ''))
  const [picked, setPicked] = useState(() => {
    if (initialMilestoneId) return [initialMilestoneId]
    const start = initialDealId || (billable.length === 1 ? billable[0].id : '')
    return start ? readyMilestonesFor(start).map(m => m.id) : []
  })
  const [dueDate, setDueDate] = useState(addDays(today, DEFAULT_TERM_DAYS))
  const [checked, setChecked] = useState(false)
  const [vatMode, setVatMode] = useState('inclusive')

  const deal = deals.find(d => d.id === dealId)
  const ready = deal ? readyMilestonesFor(deal.id) : []
  const selected = ready.filter(m => picked.includes(m.id))
  const currency = currencyOf(deal)
  const vat = vatBreakdown(selected.reduce((sum, m) => sum + (Number(m.amount) || 0), 0), vatMode)
  const termDays = daysBetween(today, dueDate)

  function chooseDeal(id) {
    setDealId(id)
    setPicked(id ? readyMilestonesFor(id).map(m => m.id) : [])
  }
  const toggle = id => setPicked(list => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]))

  function submit(event) {
    event.preventDefault()
    setChecked(true)
    if (!deal || !selected.length || !dueDate || termDays === null || termDays < 0) return
    onSave({ dealId: deal.id, milestoneIds: selected.map(m => m.id), dueDate, vatMode })
  }

  return (
    <form onSubmit={submit} className="form-grid statement-form" noValidate>
      <label className="field">
        <span>Closed-won deal</span>
        <select value={dealId} onChange={e => chooseDeal(e.target.value)} required>
          <option value="">Select a deal to bill</option>
          {billable.map(d => <option key={d.id} value={d.id}>{d.title} — {d.client_name} ({readyMilestonesFor(d.id).length} ready)</option>)}
        </select>
      </label>
      {!billable.length && <p className="form-note">No milestones are ready to bill. Mark a milestone “Ready to bill” on the Milestones page first.</p>}

      {deal && (
        <fieldset className="statement-milestones">
          <legend>Milestones to bill <small>Tick one or more</small></legend>
          {ready.map(m => (
            <label key={m.id} className="statement-pick" data-picked={picked.includes(m.id) || undefined}>
              <input type="checkbox" checked={picked.includes(m.id)} onChange={() => toggle(m.id)} />
              <span className="statement-pick-main">
                <b>{m.name}</b>
                {m.description && <small>{m.description}</small>}
                <small>{shareOf(m, deal.value)}% · target {formatDate(m.due_date)}</small>
              </span>
              <Money value={m.amount} currency={currency} />
            </label>
          ))}
          {checked && !selected.length && <p className="form-note" role="alert">Tick at least one milestone.</p>}
        </fieldset>
      )}

      <div className="statement-vat">
        <span id="statement-vat-label">VAT (12%)</span>
        <div className="pipeline-view-switch" role="group" aria-labelledby="statement-vat-label">
          <button type="button" aria-pressed={vatMode === 'inclusive'} onClick={() => setVatMode('inclusive')}>VAT inclusive</button>
          <button type="button" aria-pressed={vatMode === 'exclusive'} onClick={() => setVatMode('exclusive')}>VAT exclusive</button>
        </div>
        <small>{vatMode === 'inclusive' ? 'The milestone amounts already include 12% VAT.' : '12% VAT is added on top of the milestone amounts.'}</small>
      </div>

      <div className="statement-dates">
        <label className="field">
          <span>Due date</span>
          <input type="date" value={dueDate} min={today} required onChange={e => setDueDate(e.target.value)} />
        </label>
        <p className="form-note">
          {termDays !== null && termDays >= 0
            ? <>Payment terms on the statement: within <b>{termWords(termDays)}</b> from today.</>
            : 'Pick a due date from today onwards.'}
        </p>
      </div>

      {deal && selected.length > 0 && (
        <div className="statement-total">
          <dl className="statement-vat-lines">
            <div><dt>{vatMode === 'inclusive' ? 'Amount net of VAT' : 'Subtotal (VAT exclusive)'}</dt><dd>{formatAmount(vat.net, currency)}</dd></div>
            <div><dt>{vatMode === 'inclusive' ? 'VAT (12%), included' : 'Add: VAT (12%)'}</dt><dd>{formatAmount(vat.vat, currency)}</dd></div>
          </dl>
          <div className="statement-total-due">
            <span>Total amount due · {selected.length} {selected.length === 1 ? 'milestone' : 'milestones'}</span>
            <b>{formatAmount(vat.total, currency)}</b>
          </div>
        </div>
      )}
      <p className="form-note">The statement gets the next number automatically and cannot be edited after it is issued. If something is wrong, cancel it and issue a new one.</p>
      {error && <p className="form-note" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="button" className="outline" onClick={onCancel}>Cancel</button>
        <button className="primary" disabled={busy || !deal}>{busy ? 'Issuing…' : 'Issue billing statement'}</button>
      </div>
    </form>
  )
}
