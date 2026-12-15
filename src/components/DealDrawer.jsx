// Deal details side panel (UI component), opened from the pipeline, milestones or search.
// Shows billing progress, the next step, milestones with their statements, and the activity
// log (read live through services/deals.js; notes are added there too). Other changes go back
// to the Dashboard through the on* props. Exports the DealDrawer component.
import { useEffect, useState } from 'react'
import { X, Pencil, Archive, ArrowRight, Check, FileDown, Trophy, CircleSlash, MessageSquare, ArrowRightLeft, Send } from 'lucide-react'
import { InitialsBadge, DueChip, Money, StatusPill } from './ui.jsx'
import { invoiceAmount } from '../lib/format.js'
import { isOpenStatement, milestoneLabel } from '../lib/statements.js'
import { shareOf, shareOfList } from '../lib/milestoneSchedule.js'
import { MAX_NOTE_LENGTH, addNote, watchActivity } from '../services/deals.js'

const OPEN_STAGES = ['Lead', 'Qualified', 'Proposal Sent']
const STEP_LABELS = ['Won', 'Scheduled', 'Billed', 'Paid']
// Shares are worked out from each amount over the deal's current value.
const shareFor = value => list => shareOfList(list, value)

/**
 * Everything about one deal in one place: its details, how far its billing has come,
 * the single next step with the button that does it, every milestone payment with its
 * billing statement, and the deal's notes and stage history. Escape closes it.
 * @param {object} props
 * @param {object} props.deal            The deal record (see types.js Deal).
 * @param {object[]} props.milestones    The deal's milestones.
 * @param {object[]} props.statements    The deal's billing statements.
 * @param {string} props.ownerName       Name of the assigned sales representative.
 * @param {number} props.today           Today as a calendar day number (see workspaceDates.js).
 * @param {boolean} props.isAdmin        Shows administrator-only actions (mark paid, archive).
 * @param {boolean} props.busy           Disables billing buttons while a save is running.
 * @param {(value: any) => string} props.formatDate
 * @param {(statement: object) => string} props.statusFor  Displayed statement status.
 * @param {{ uid: string, name: string }} props.author  The signed-in user, for activity notes.
 * @param {() => void} props.onClose
 * @param {() => void} props.onEdit
 * @param {() => void} props.onArchive
 * @param {(stage: string) => void} props.onMoveStage
 * @param {() => void} props.onSchedule  Opens the milestone schedule form for this deal.
 * @param {(milestone: object, status: string) => void} props.onMilestoneStatus
 * @param {(milestone?: object) => void} props.onCreateStatement
 * @param {(statement: object) => void} props.onMarkPaid
 * @param {(statement: object) => void} props.onCancelStatement
 * @param {(statement: object) => void} props.onDownload
 * @param {(statement: object) => void} [props.onOpenStatement]  Shows a statement's full details.
 */
export default function DealDrawer({
  deal, milestones, statements, ownerName, today, isAdmin, busy, formatDate, statusFor, author,
  onClose, onEdit, onArchive, onMoveStage, onSchedule, onMilestoneStatus, onCreateStatement, onMarkPaid, onCancelStatement, onDownload, onOpenStatement,
}) {
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const statementFor = milestone => statements.find(s => s.id === milestone.invoice_id)
  const ordered = [...milestones].sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))
  const share = shareFor(deal.value)
  const scheduled = share(milestones)
  const billedShare = share(milestones.filter(m => ['Invoiced', 'Paid'].includes(m.status)))
  const paidShare = share(milestones.filter(m => m.status === 'Paid'))
  const won = deal.stage === 'Closed Won'
  const lost = deal.stage === 'Closed Lost'
  const reached = [won, won && scheduled >= 100, won && scheduled > 0 && billedShare >= 100, won && scheduled > 0 && paidShare >= 100]
  const next = nextStep({ deal, ordered, statements, scheduled, isAdmin, statusFor })
  const live = statements.filter(s => statusFor(s) !== 'Cancelled')

  return (
    <div className="drawer-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <aside className="deal-drawer" role="dialog" aria-modal="true" aria-labelledby="deal-drawer-title">
        <header className="drawer-head">
          <div>
            <span className="drawer-eyebrow">{deal.client_name || 'No client linked'}</span>
            <h2 id="deal-drawer-title">{deal.title || 'Untitled deal'}</h2>
          </div>
          <div className="drawer-head-actions">
            <button type="button" className="icon-btn" onClick={onEdit} aria-label="Edit deal" title="Edit deal"><Pencil size={16} /></button>
            {isAdmin && onArchive && <button type="button" className="icon-btn" onClick={onArchive} aria-label="Archive deal" title="Archive deal"><Archive size={16} /></button>}
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close deal details" title="Close"><X size={18} /></button>
          </div>
        </header>

        <dl className="drawer-facts">
          <div><dt>Value</dt><dd className="drawer-value"><Money value={deal.value} record={deal} /></dd></div>
          <div><dt>Stage</dt><dd><span className="pill" data-tone={won ? 'complete' : lost ? 'alert' : 'positive'}>{deal.stage}</span></dd></div>
          <div><dt>Owner</dt><dd className="drawer-owner"><InitialsBadge name={ownerName} size={22} round />{ownerName}</dd></div>
          <div><dt>Expected close</dt><dd>{formatDate(deal.expected_close)}{OPEN_STAGES.includes(deal.stage) && <> <DueChip value={deal.expected_close} today={today} label="Closes" lateLabel="past close date" /></>}</dd></div>
          <div><dt>Probability</dt><dd>{Number(deal.probability) || 0}%</dd></div>
          <div><dt>Currency</dt><dd>{deal.currency === 'USD' ? 'USD' : 'PHP'}</dd></div>
        </dl>

        {!lost && (
          <ol className="billing-steps" aria-label="Billing progress">
            {STEP_LABELS.map((label, index) => (
              <li key={label} data-done={reached[index] || undefined}>
                <span className="step-dot" aria-hidden="true">{reached[index] ? <Check size={12} /> : index + 1}</span>
                <span>{label}</span>
              </li>
            ))}
          </ol>
        )}

        {next && (
          <section className="next-step" data-tone={next.tone}>
            <span className="next-label">{next.tone === 'done' ? 'All done' : 'Next step'}</span>
            <p>{next.text}</p>
            {next.actions?.length > 0 && (
              <div className="next-actions">
                {next.actions.map(action => (
                  <button key={action.label} type="button" className={action.secondary ? 'outline' : 'primary'} disabled={busy}
                    onClick={() => runAction(action, { onMoveStage, onSchedule, onMilestoneStatus, onCreateStatement, onMarkPaid })}>
                    {action.icon === 'won' && <Trophy size={15} aria-hidden="true" />}
                    {action.icon === 'lost' && <CircleSlash size={15} aria-hidden="true" />}
                    {action.label}
                    {!action.icon && !action.secondary && <ArrowRight size={15} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {won && (
          <section className="drawer-section">
            <header>
              <h3>Milestone payments</h3>
              <span>{scheduled}% scheduled · {paidShare}% paid</span>
            </header>
            {ordered.length === 0 ? (
              <p className="drawer-empty">No milestone payments yet.</p>
            ) : (
              <ul className="drawer-milestones">
                {ordered.map(milestone => {
                  const statement = statementFor(milestone)
                  return (
                    <li key={milestone.id}>
                      <div className="ms-main">
                        <b>{milestone.name}</b>
                        {milestone.description && <small className="ms-desc">{milestone.description}</small>}
                        <small>{shareOf(milestone, deal.value)}% · target {formatDate(milestone.due_date)}</small>
                      </div>
                      <div className="ms-side">
                        <strong><Money value={milestone.amount} record={deal} /></strong>
                        <span className="pill" data-tone={milestone.status === 'Paid' ? 'complete' : milestone.status === 'Pending' ? 'neutral' : 'positive'}>{milestoneLabel(milestone.status)}</span>
                      </div>
                      {statement && <span className="ms-invoice">On billing statement {statement.invoice_number}</span>}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )}

        {statements.length > 0 && (
          <section className="drawer-section">
            <header>
              <h3>Billing statements</h3>
              <span>
                Billed <Money value={live.reduce((sum, s) => sum + invoiceAmount(s), 0)} record={deal} inline />
                {' · '}paid <Money value={live.filter(s => statusFor(s) === 'Paid').reduce((sum, s) => sum + invoiceAmount(s), 0)} record={deal} inline />
              </span>
            </header>
            <ul className="drawer-milestones">
              {[...statements].sort((a, b) => String(b.issue_date).localeCompare(String(a.issue_date))).map(statement => {
                const status = statusFor(statement)
                return (
                  <li key={statement.id}>
                    <div className="ms-main">
                      {onOpenStatement
                        ? <button type="button" className="row-open" onClick={() => onOpenStatement(statement)} title="Show billing statement details"><b>{statement.invoice_number}</b></button>
                        : <b>{statement.invoice_number}</b>}
                      <small>{statement.milestone_title || 'Milestone payment'}</small>
                      <small>Issued {formatDate(statement.issue_date)} · due {formatDate(statement.due_date)}</small>
                    </div>
                    <div className="ms-side">
                      <strong><Money value={invoiceAmount(statement)} record={statement} /></strong>
                      <StatusPill value={status} />
                    </div>
                    <div className="ms-invoice statement-actions">
                      <button type="button" className="small-action" onClick={() => onDownload(statement)}><FileDown size={14} aria-hidden="true" /> Download billing</button>
                      {isAdmin && isOpenStatement(statement) && <button type="button" className="small-action" disabled={busy} onClick={() => onMarkPaid(statement)}>Mark as Paid</button>}
                      {isOpenStatement(statement) && <button type="button" className="small-action danger" disabled={busy} onClick={() => onCancelStatement(statement)}>Cancel</button>}
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        <ActivityLog dealId={deal.id} author={author} formatDate={formatDate} />
      </aside>
    </div>
  )
}

/* Notes and stage changes for one deal, newest first. Listens only while the drawer is open. */
function ActivityLog({ dealId, author, formatDate }) {
  const [entries, setEntries] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => watchActivity(dealId, list => { setEntries(list); setLoadError('') }, failure => setLoadError(failure.message)), [dealId])

  async function submit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      await addNote(dealId, text, author)
      setText('')
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSaving(false)
    }
  }

  const when = value => {
    const date = value?.toDate?.()
    return date ? `${formatDate(date)} · ${date.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' })}` : 'Just now'
  }

  return (
    <section className="drawer-section">
      <header><h3>Notes &amp; activity</h3><span>{entries ? `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}` : ''}</span></header>
      <form className="note-form" onSubmit={submit}>
        <textarea value={text} onChange={e => setText(e.target.value)} maxLength={MAX_NOTE_LENGTH} rows={2} placeholder="Add a note: a call, a meeting, what the client asked for…" aria-label="New note" />
        <button type="submit" className="primary" disabled={saving || !text.trim()}><Send size={14} aria-hidden="true" /> {saving ? 'Saving…' : 'Add note'}</button>
      </form>
      {error && <p className="form-note" role="alert">{error}</p>}
      {loadError ? <p className="drawer-empty">Could not load notes: {loadError}</p>
        : entries === null ? <p className="drawer-empty">Loading notes…</p>
          : entries.length === 0 ? <p className="drawer-empty">No notes yet. Stage changes are recorded here automatically.</p> : (
            <ol className="activity-list">
              {entries.map(entry => (
                <li key={entry.id} data-type={entry.type}>
                  <span className="activity-icon" aria-hidden="true">{entry.type === 'stage' ? <ArrowRightLeft size={13} /> : <MessageSquare size={13} />}</span>
                  <div>
                    <p>{entry.text}</p>
                    <small>{entry.author_name || 'Someone'} · {when(entry.created_at)}</small>
                  </div>
                </li>
              ))}
            </ol>
          )}
    </section>
  )
}

/** Calls the drawer prop that matches a next-step button (see nextStep). */
function runAction(action, handlers) {
  const { kind, payload } = action
  if (kind === 'stage') handlers.onMoveStage(payload)
  else if (kind === 'schedule') handlers.onSchedule()
  else if (kind === 'ready') handlers.onMilestoneStatus(payload, 'Ready to Invoice')
  else if (kind === 'statement') handlers.onCreateStatement(payload)
  else if (kind === 'pay') handlers.onMarkPaid(payload)
}

/** The one thing to do next for this deal, from closing it through to the last payment. */
function nextStep({ deal, ordered, statements, scheduled, isAdmin, statusFor }) {
  if (OPEN_STAGES.includes(deal.stage)) {
    return {
      text: 'Close this deal. Once it is won, you can create its milestone payments here.',
      actions: [
        { label: 'Mark Closed Won', kind: 'stage', payload: 'Closed Won', icon: 'won' },
        { label: 'Mark Closed Lost', kind: 'stage', payload: 'Closed Lost', icon: 'lost', secondary: true },
      ],
    }
  }
  if (deal.stage === 'Closed Lost') return { tone: 'muted', text: 'This deal was lost, so there is nothing to bill.' }
  if (scheduled < 100) {
    return {
      text: scheduled === 0 ? 'Create the milestone payments for this deal (for example 30 / 40 / 30).' : `Only ${scheduled}% is scheduled. Add milestone payments for the remaining ${Math.round((100 - scheduled) * 100) / 100}%.`,
      actions: [{ label: 'Create milestone payments', kind: 'schedule' }],
    }
  }
  const waiting = statements.filter(isOpenStatement).sort((a, b) => String(a.issue_date).localeCompare(String(b.issue_date)))
  if (waiting.length) {
    const statement = waiting[0]
    const delayed = statusFor(statement) === 'Delayed'
    return isAdmin
      ? { tone: delayed ? 'alert' : undefined, text: `${delayed ? 'Delayed: billing statement' : 'Billing statement'} ${statement.invoice_number} is waiting for payment. Mark it paid once the client pays.`, actions: [{ label: 'Mark as Paid', kind: 'pay', payload: statement }] }
      : { tone: delayed ? 'alert' : 'muted', text: `Waiting for the client to pay billing statement ${statement.invoice_number}. An administrator marks it paid.` }
  }
  const ready = ordered.filter(m => m.status === 'Ready to Invoice' && !m.invoice_id)
  if (ready.length) {
    return {
      text: ready.length === 1 ? `Issue a billing statement for "${ready[0].name}".` : `${ready.length} milestones are ready to bill. Issue one billing statement for them.`,
      actions: [{ label: 'Create billing statement', kind: 'statement', payload: ready[0] }],
    }
  }
  const pending = ordered.find(m => m.status === 'Pending')
  if (pending) return { text: `When "${pending.name}" is due for billing, mark it ready to bill.`, actions: [{ label: 'Mark ready to bill', kind: 'ready', payload: pending }] }
  return { tone: 'done', text: 'Every milestone is billed and paid. This deal is fully billed.' }
}
