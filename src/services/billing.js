// Billing statements. Stored in the `invoices` collection (its original name, kept so existing
// records and indexes stay valid); everything people see calls them billing statements.
//
// A statement bills one or more Ready milestones of one deal. Once issued it is never edited:
// it can be marked Paid (administrators) or Cancelled, which returns its milestones to Ready.
import { collection, doc, increment, runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase/config.js'
import { invoiceAmount, isDateOnly, manilaToday } from '../lib/format.js'
import { addressFieldsOf, addressText } from '../lib/address.js'
import { primaryContactOf } from '../lib/contacts.js'
import { currencyOf, toPhp } from '../lib/currency.js'
import { daysBetween, isOpenStatement, vatBreakdown, VAT_MODES } from '../lib/statements.js'
import { shareOf } from '../lib/milestoneSchedule.js'

/** Most milestones one billing statement may bill. */
export const MAX_MILESTONES_PER_STATEMENT = 10

/** Reads one document inside a transaction; throws "<label> not found." if it is missing. */
async function readDocument(transaction, collectionName, id, label) {
  if (!id) throw new Error(`${label} not found.`)
  const ref = doc(db, collectionName, id)
  const snapshot = await transaction.get(ref)
  if (!snapshot.exists()) throw new Error(`${label} not found.`)
  return { ref, data: snapshot.data() }
}

const milestoneIdsOf = statement => (Array.isArray(statement.milestone_ids) && statement.milestone_ids.length
  ? statement.milestone_ids
  : [statement.milestone_id].filter(Boolean))

/** The statement's milestones, checking each one still points back at it. */
async function readLinkedMilestones(transaction, statementId, statement) {
  const milestones = []
  for (const id of milestoneIdsOf(statement)) {
    const milestone = await readDocument(transaction, 'milestones', id, 'Milestone')
    if (milestone.data.invoice_id !== statementId || milestone.data.deal_id !== statement.deal_id) {
      throw new Error('A milestone is no longer linked to this billing statement.')
    }
    milestones.push(milestone)
  }
  return milestones
}

/**
 * Issues a billing statement for one or more Ready milestones of the same deal.
 * The milestone amounts are either VAT inclusive (they already contain 12% VAT) or VAT
 * exclusive (12% VAT is added on top); the statement's amount is the total due with VAT.
 * @param {{ dealId: string, milestoneIds: string[], dueDate: string, vatMode?: 'inclusive'|'exclusive', user: { uid: string } }} input
 * @returns {Promise<{ id: string, number: string }>}
 */
export async function createStatement({ dealId, milestoneIds, dueDate, vatMode = 'inclusive', user }) {
  if (!user?.uid) throw new Error('Sign in to create a billing statement.')
  const ids = [...new Set(milestoneIds ?? [])]
  if (!ids.length) throw new Error('Select at least one milestone to bill.')
  if (ids.length > MAX_MILESTONES_PER_STATEMENT) throw new Error(`A statement can bill up to ${MAX_MILESTONES_PER_STATEMENT} milestones.`)

  const issueDate = manilaToday()
  if (!isDateOnly(dueDate)) throw new Error('Enter a valid due date.')
  if (dueDate < issueDate) throw new Error('The due date cannot be before today.')
  if (!VAT_MODES.includes(vatMode)) throw new Error('Choose whether the amounts are VAT inclusive or exclusive.')

  const [year, month] = issueDate.split('-')
  // The sequence continues across months within the Manila calendar year.
  const prefix = `${year}-${month}-`

  return runTransaction(db, async transaction => {
    const { data: deal } = await readDocument(transaction, 'deals', dealId, 'Deal')
    if (deal.stage !== 'Closed Won') throw new Error('Only closed-won deals can be billed.')
    if (!deal.assigned_to) throw new Error('Assign the deal before billing it.')

    const milestones = []
    for (const id of ids) {
      const { ref, data } = await readDocument(transaction, 'milestones', id, 'Milestone')
      if (data.deal_id !== dealId) throw new Error('Every milestone must belong to the same deal.')
      if (data.status !== 'Ready to Invoice' || data.invoice_id) throw new Error(`"${data.name}" is no longer ready to bill.`)
      if (!Number.isFinite(data.amount) || data.amount < 0) throw new Error(`"${data.name}" has an invalid amount.`)
      if (data.assigned_to && data.assigned_to !== deal.assigned_to) throw new Error('The milestone and deal have different owners.')
      milestones.push({ id, ref, data })
    }
    milestones.sort((a, b) => String(a.data.due_date).localeCompare(String(b.data.due_date)))

    const { data: client } = await readDocument(transaction, 'clients', deal.client_id, 'Client')
    const counterRef = doc(db, 'counters', `invoices_${year}`)
    const counter = await transaction.get(counterRef)
    const previousSequence = counter.exists() ? counter.data().last_sequence : 0
    const sequence = previousSequence + 1
    if (!Number.isSafeInteger(previousSequence) || previousSequence < 0 || !Number.isSafeInteger(sequence)) {
      throw new Error('The statement number counter is invalid.')
    }

    const number = `${prefix}${String(sequence).padStart(3, '0')}`
    const statementRef = doc(collection(db, 'invoices'))
    const contact = primaryContactOf(client)
    const vat = vatBreakdown(milestones.reduce((sum, m) => sum + m.data.amount, 0), vatMode)
    const amount = vat.total
    const items = milestones.map(({ id, data }) => ({
      milestone_id: id,
      name: data.name ?? '',
      description: data.description ?? '',
      percentage: shareOf(data, deal.value), // of the contract value when billed
      amount: data.amount,
      ...(Array.isArray(data.line_items) && data.line_items.length ? { line_items: data.line_items } : {}),
    }))

    transaction.set(counterRef, { prefix, last_sequence: sequence, updated_at: serverTimestamp() })
    transaction.set(statementRef, {
      invoice_number: number,
      milestone_ids: milestones.map(m => m.id),
      milestone_id: milestones[0].id,
      milestone_title: items.map(item => item.name).join(', '),
      items,
      deal_id: dealId,
      deal_title: deal.title ?? '',
      deal_value: Number(deal.value) || 0,
      client_id: deal.client_id,
      client_name: client.company_name ?? '',
      client_tin: client.tin ?? '',
      client_address: addressText(client),
      ...addressFieldsOf(client),
      contact_name: contact?.name ?? '',
      contact_position: contact?.position ?? '',
      contact_email: contact?.email ?? '',
      assigned_to: deal.assigned_to,
      amount,
      vat_mode: vat.mode,
      vat_rate: vat.rate,
      vat_net: vat.net,
      vat_amount: vat.vat,
      currency: currencyOf(deal),
      issue_date: issueDate,
      due_date: dueDate,
      payment_days: daysBetween(issueDate, dueDate),
      status: 'Issued',
      payment_reference: null,
      issued_by_uid: user.uid,
      paid_at: null,
      paid_marked_by_uid: null,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    })
    for (const { ref, data } of milestones) {
      transaction.update(ref, {
        status: 'Invoiced',
        invoice_id: statementRef.id,
        invoice_number: number,
        ...(!data.assigned_to && { assigned_to: deal.assigned_to }),
        updated_at: serverTimestamp(),
      })
    }
    return { id: statementRef.id, number }
  })
}

/**
 * Marks a statement paid (administrators): the statement and all its milestones become Paid,
 * and the client's billed total grows by the amount in PHP, at `usdRate` for USD statements.
 * @param {{ statement: { id: string }, paymentReference?: string, usdRate?: number, user: { uid: string } }} input
 */
export async function markPaid({ statement, paymentReference, usdRate, user }) {
  if (!user?.uid) throw new Error('Sign in to record a payment.')
  const reference = paymentReference?.trim() || null

  return runTransaction(db, async transaction => {
    const { ref, data } = await readDocument(transaction, 'invoices', statement.id, 'Billing statement')
    if (!isOpenStatement(data)) throw new Error('Only issued billing statements can be marked paid.')

    const milestones = await readLinkedMilestones(transaction, statement.id, data)
    let clientId = data.client_id || milestones[0]?.data.client_id
    if (!clientId) {
      const { data: deal } = await readDocument(transaction, 'deals', data.deal_id, 'Deal')
      clientId = deal.client_id
    }
    if (!clientId) throw new Error('The billing statement is missing its client.')

    const amount = invoiceAmount(data)
    if (!Number.isFinite(amount) || amount < 0) throw new Error('The billing statement amount is invalid.')
    const currency = currencyOf(data)
    if (currency === 'USD' && !(usdRate > 0)) throw new Error('The USD exchange rate is not available. Try again in a moment.')
    const amountPhp = toPhp(amount, currency, usdRate)

    transaction.update(ref, {
      status: 'Paid',
      paid_at: serverTimestamp(),
      paid_marked_by_uid: user.uid,
      payment_reference: reference,
      amount_php: amountPhp,
      php_rate: currency === 'USD' ? usdRate : 1,
      updated_at: serverTimestamp(),
    })
    for (const milestone of milestones) transaction.update(milestone.ref, { status: 'Paid', updated_at: serverTimestamp() })
    transaction.update(doc(db, 'clients', clientId), { total_billed_php: increment(amountPhp), updated_at: serverTimestamp() })
  })
}

/**
 * Cancels an issued statement (a mistake is never edited; it is cancelled and issued again).
 * Its milestones go back to Ready to bill. The statement stays on record as Cancelled.
 * @param {{ statement: { id: string }, user: { uid: string } }} input
 */
export async function cancelStatement({ statement, user }) {
  if (!user?.uid) throw new Error('Sign in to cancel a billing statement.')
  return runTransaction(db, async transaction => {
    const { ref, data } = await readDocument(transaction, 'invoices', statement.id, 'Billing statement')
    if (!isOpenStatement(data)) throw new Error('Only issued billing statements can be cancelled.')
    const milestones = await readLinkedMilestones(transaction, statement.id, data)
    transaction.update(ref, { status: 'Cancelled', cancelled_at: serverTimestamp(), cancelled_by_uid: user.uid, updated_at: serverTimestamp() })
    for (const milestone of milestones) {
      transaction.update(milestone.ref, { status: 'Ready to Invoice', invoice_id: null, invoice_number: null, updated_at: serverTimestamp() })
    }
  })
}
