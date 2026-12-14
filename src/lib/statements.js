// Billing statement statuses and wording.
//
// Stored statuses are Issued, Paid and Cancelled. Delayed is shown, not stored: an Issued
// statement more than 30 days after its issue date. Statements are never edited; a mistake is
// fixed by cancelling the statement (its milestones become billable again) and issuing a new one.
// Older records used Draft / Sent (now read as Issued) and Void (now read as Cancelled).
// Pure helpers (no Firestore access), used by the UI, the PDF builder and the reports.

/** Days after issue before an unpaid statement is shown as Delayed. */
export const DELAY_DAYS = 30
/** Default payment terms: the due date starts this many days after the issue date. */
export const DEFAULT_TERM_DAYS = 15
/** Statuses people can filter by (Delayed is derived, the rest are stored). */
export const STATEMENT_STATUSES = ['Issued', 'Delayed', 'Paid', 'Cancelled']

const DAY_MS = 24 * 60 * 60 * 1000
const dayOf = value => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value) / DAY_MS : null)

/** Issued, Paid or Cancelled, mapping the older stored statuses. */
export function storedStatus(statement) {
  const status = String(statement?.status ?? '').trim()
  if (status === 'Paid' || status === 'Cancelled') return status
  if (status === 'Void') return 'Cancelled'
  return 'Issued'
}

/** True for a statement still waiting for payment (Issued or Delayed). */
export const isOpenStatement = statement => storedStatus(statement) === 'Issued'

/** Days since the statement was issued, given today as a calendar day number (see workspaceDates). */
export function daysSinceIssue(statement, today) {
  const issued = dayOf(statement?.issue_date)
  return issued === null || !Number.isFinite(today) ? null : Math.round(today - issued)
}

/** Issued / Delayed / Paid / Cancelled as shown to people. */
export function statementStatus(statement, today) {
  const status = storedStatus(statement)
  if (status !== 'Issued') return status
  const days = daysSinceIssue(statement, today)
  return days !== null && days > DELAY_DAYS ? 'Delayed' : 'Issued'
}

/** 'YYYY-MM-DD' that is `days` after `date` ('YYYY-MM-DD'). */
export function addDays(date, days) {
  const day = dayOf(date)
  return day === null ? '' : new Date((day + days) * DAY_MS).toISOString().slice(0, 10)
}

/** Whole days from one 'YYYY-MM-DD' to another. */
export function daysBetween(from, to) {
  const start = dayOf(from)
  const end = dayOf(to)
  return start === null || end === null ? null : Math.round(end - start)
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

/** 0–999 in words: 15 → "fifteen", 45 → "forty-five", 120 → "one hundred twenty". */
export function numberInWords(value) {
  const n = Math.max(0, Math.min(999, Math.floor(Number(value) || 0)))
  if (n < 20) return ONES[n]
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '')
  return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${numberInWords(n % 100)}` : ''}`
}

/** "fifteen (15) days" for the payment terms line. */
export const termWords = days => `${numberInWords(days)} (${days}) ${days === 1 ? 'day' : 'days'}`

/** "29 November 2026" for the statement's Date Issued. */
export function longDate(value) {
  const day = dayOf(value)
  if (day === null) return ''
  return new Date(day * DAY_MS).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** The milestones a statement bills, for records made before statements could bill several. */
export function statementItems(statement) {
  if (Array.isArray(statement?.items) && statement.items.length) return statement.items
  return [{
    milestone_id: statement?.milestone_id ?? '',
    name: statement?.milestone_title || 'Professional services',
    description: '',
    percentage: null,
    amount: Number(statement?.amount ?? statement?.total ?? 0) || 0,
  }]
}

/** Display names for milestone statuses (the stored values keep their original names). */
export const MILESTONE_LABELS = { Pending: 'Pending', 'Ready to Invoice': 'Ready to bill', Invoiced: 'Billed', Paid: 'Paid' }
/** The display name of a stored milestone status ('Pending' when empty). @param {string} [status] @returns {string} */
export const milestoneLabel = status => MILESTONE_LABELS[status] ?? status ?? 'Pending'

/** Philippine value-added tax rate. */
export const VAT_RATE = 0.12
/** How milestone amounts relate to VAT: already included, or added on top. */
export const VAT_MODES = ['inclusive', 'exclusive']

const cents = value => Math.round((Number(value) || 0) * 100) / 100

/**
 * The VAT breakdown of a sum of milestone amounts.
 * inclusive: the amounts already contain 12% VAT (net = sum / 1.12, total = sum).
 * exclusive: 12% VAT is added on top (net = sum, total = sum × 1.12).
 * @param {number} sum   Milestone amounts added up.
 * @param {'inclusive'|'exclusive'} mode
 * @returns {{ mode: string, rate: number, net: number, vat: number, total: number }}
 */
export function vatBreakdown(sum, mode = 'inclusive') {
  const base = cents(sum)
  if (mode === 'exclusive') {
    const vat = cents(base * VAT_RATE)
    return { mode, rate: VAT_RATE, net: base, vat, total: cents(base + vat) }
  }
  const net = cents(base / (1 + VAT_RATE))
  return { mode: 'inclusive', rate: VAT_RATE, net, vat: cents(base - net), total: base }
}

/** A statement's stored VAT breakdown, or null for statements issued before VAT was recorded. */
export function statementVat(statement) {
  if (!VAT_MODES.includes(statement?.vat_mode)) return null
  const rate = Number.isFinite(statement.vat_rate) ? statement.vat_rate : VAT_RATE
  return { mode: statement.vat_mode, rate, net: Number(statement.vat_net) || 0, vat: Number(statement.vat_amount) || 0, total: Number(statement.amount) || 0 }
}
