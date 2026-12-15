// Billing statement details side panel (UI component), opened by clicking a row on the
// Billing Statements page. Shows everything recorded on one statement: amounts and VAT, dates,
// payment, who it is billed to, the project and each milestone billed. Changes go back to the
// Dashboard through the on* props. Exports the StatementDrawer component.
import { useEffect } from 'react'
import { X, FileDown, BriefcaseBusiness, Ban } from 'lucide-react'
import { DueChip, Money, StatusPill } from './ui.jsx'
import { invoiceAmount } from '../lib/format.js'
import { currencyOf, formatAmount } from '../lib/currency.js'
import { isOpenStatement, statementVat } from '../lib/statements.js'

/**
 * Everything about one billing statement in one place. Escape or the backdrop closes it.
 * @param {object} props
 * @param {object} props.statement      The billing statement (see types.js Invoice).
 * @param {string} props.status         Displayed status (Issued, Delayed, Paid, Cancelled).
 * @param {number} props.today          Today as a calendar day number (see workspaceDates.js).
 * @param {boolean} props.isAdmin       Shows Mark as Paid.
 * @param {boolean} props.canCancel     The user may cancel this statement.
 * @param {boolean} props.busy          Disables the billing buttons while a save is running.
 * @param {string} props.ownerName      The sales representative the statement belongs to.
 * @param {string} props.issuedByName   Who issued it.
 * @param {(value: any) => string} props.formatDate
 * @param {() => void} props.onClose
 * @param {() => void} props.onDownload
 * @param {() => void} props.onMarkPaid
 * @param {() => void} props.onCancel
 * @param {() => void} [props.onOpenContract]  Opens the project's contract details.
 */
export default function StatementDrawer({
  statement, status, today, isAdmin, canCancel, busy, ownerName, issuedByName, formatDate,
  onClose, onDownload, onMarkPaid, onCancel, onOpenContract,
}) {
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const open = isOpenStatement(statement)
  const total = invoiceAmount(statement)
  const vat = statementVat(statement)
  const usd = currencyOf(statement) === 'USD'
  const items = statement.items?.length
    ? statement.items
    : [{ milestone_id: statement.milestone_id || 'only', name: statement.milestone_title || 'Milestone payment', amount: total }]
  const contact = [statement.contact_name, statement.contact_position].filter(Boolean).join(', ')
  const project = statement.deal_title ?? statement.project

  return (
    <div className="drawer-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <aside className="deal-drawer" role="dialog" aria-modal="true" aria-labelledby="statement-drawer-title">
        <header className="drawer-head">
          <div>
            <span className="drawer-eyebrow">{statement.client_name || 'No client'}</span>
            <h2 id="statement-drawer-title">Billing statement {statement.invoice_number}</h2>
          </div>
          <div className="drawer-head-actions">
            <button type="button" className="icon-btn" onClick={onDownload} aria-label="Download PDF" title="Download PDF"><FileDown size={16} /></button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close billing statement details" title="Close"><X size={18} /></button>
          </div>
        </header>

        <dl className="drawer-facts">
          <div><dt>Total amount due</dt><dd className="drawer-value"><Money value={total} record={statement} /></dd></div>
          <div><dt>Status</dt><dd><StatusPill value={status} />{statement.archived && <span className="pill" data-tone="neutral">Archived</span>}</dd></div>
          <div><dt>Date issued</dt><dd>{formatDate(statement.issue_date)}</dd></div>
          <div><dt>Due date</dt><dd>{formatDate(statement.due_date)}{open && <DueChip value={statement.due_date} today={today} />}</dd></div>
          <div><dt>Payment terms</dt><dd>{Number(statement.payment_days) > 0 ? `${statement.payment_days} days from issue` : '—'}</dd></div>
          <div><dt>Currency</dt><dd>{usd ? 'USD' : 'PHP'}</dd></div>
        </dl>

        {(open && (isAdmin || canCancel)) && (
          <div className="next-actions">
            {isAdmin && <button type="button" className="primary" disabled={busy} onClick={onMarkPaid}>Mark as Paid</button>}
            {canCancel && <button type="button" className="outline danger" disabled={busy} onClick={onCancel}><Ban size={15} aria-hidden="true" /> Cancel statement</button>}
          </div>
        )}

        {status === 'Paid' && (
          <section className="drawer-section">
            <header><h3>Payment</h3></header>
            <dl className="drawer-facts">
              <div><dt>Paid on</dt><dd>{formatDate(statement.paid_at)}</dd></div>
              <div><dt>Reference</dt><dd>{statement.payment_reference || '—'}</dd></div>
              {usd && Number(statement.amount_php) > 0 && (
                <div><dt>Collected in PHP</dt><dd>{formatAmount(statement.amount_php, 'PHP')}{Number(statement.php_rate) > 0 && <small className="drawer-note">at ₱{Number(statement.php_rate).toFixed(2)} per US$1</small>}</dd></div>
              )}
            </dl>
          </section>
        )}

        <section className="drawer-section">
          <header><h3>Billed to</h3></header>
          <dl className="drawer-facts">
            <div><dt>Client</dt><dd>{statement.client_name || '—'}</dd></div>
            <div><dt>Contact person</dt><dd>{contact || '—'}</dd></div>
            <div><dt>TIN</dt><dd>{statement.client_tin || '—'}</dd></div>
            <div><dt>Address</dt><dd>{statement.client_address || '—'}</dd></div>
          </dl>
        </section>

        <section className="drawer-section">
          <header>
            <h3>Project</h3>
            {onOpenContract && <button type="button" className="small-action" onClick={onOpenContract}><BriefcaseBusiness size={14} aria-hidden="true" /> Open contract</button>}
          </header>
          <dl className="drawer-facts">
            <div><dt>Project</dt><dd>{project || '—'}</dd></div>
            <div><dt>Total project cost</dt><dd>{Number(statement.deal_value) > 0 ? <Money value={statement.deal_value} record={statement} /> : '—'}</dd></div>
            <div><dt>Sales representative</dt><dd>{ownerName || '—'}</dd></div>
            <div><dt>Issued by</dt><dd>{issuedByName || '—'}</dd></div>
          </dl>
        </section>

        <section className="drawer-section">
          <header><h3>Milestones billed</h3><span>{items.length} {items.length === 1 ? 'item' : 'items'}</span></header>
          <ul className="drawer-milestones">
            {items.map((item, index) => (
              <li key={item.milestone_id || index}>
                <div className="ms-main">
                  <b>{item.name || 'Milestone payment'}</b>
                  {item.description && <small className="ms-desc">{item.description}</small>}
                  {Number(item.percentage) > 0 && <small>{item.percentage}% of the project cost</small>}
                </div>
                <div className="ms-side"><strong><Money value={item.amount} record={statement} /></strong></div>
              </li>
            ))}
          </ul>
          {vat ? (
            <dl className="drawer-lines">
              {vat.mode === 'inclusive' ? (
                <>
                  <div><dt>Amount net of VAT</dt><dd><Money value={vat.net} record={statement} inline /></dd></div>
                  <div><dt>VAT ({Math.round(vat.rate * 100)}%, included in the amounts above)</dt><dd><Money value={vat.vat} record={statement} inline /></dd></div>
                </>
              ) : (
                <>
                  <div><dt>Subtotal (VAT exclusive)</dt><dd><Money value={vat.net} record={statement} inline /></dd></div>
                  <div><dt>Add: VAT ({Math.round(vat.rate * 100)}%)</dt><dd><Money value={vat.vat} record={statement} inline /></dd></div>
                </>
              )}
              <div className="drawer-lines-total"><dt>Total amount due (VAT inclusive)</dt><dd><Money value={total} record={statement} inline /></dd></div>
            </dl>
          ) : (
            <p className="drawer-total">This statement was issued before VAT was recorded on statements. Total amount due: <Money value={total} record={statement} inline /></p>
          )}
        </section>
      </aside>
    </div>
  )
}
