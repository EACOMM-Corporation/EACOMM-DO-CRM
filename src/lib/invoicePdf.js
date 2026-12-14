// PDF generation with jsPDF, entirely in the browser (pure helper; no Firestore access).
// Builds the billing statement PDF in the layout of the company's Word template, plus
// landscape report PDFs of billing statements and of the sales pipeline. Exports
// buildStatementPdf / downloadStatementPdf, buildInvoicesPdf / downloadInvoicesPdf, and
// buildDealsPdf / downloadDealsPdf. Fonts and the logo are read from the public/ folder.
import { jsPDF } from 'jspdf'
import { formatDate, invoiceAmount } from './format.js'
import { currencyOf, formatCode, toPhp } from './currency.js'
import { addressFieldsOf } from './address.js'
import { longDate, statementItems, statementVat, termWords, daysBetween, DEFAULT_TERM_DAYS } from './statements.js'
import { WORDMARK } from './wordmark.js'
import { COMPANY, LOGO_FILE } from './company.js'

/** Draws the company name in Century Gothic (stored as outlines) with its baseline at y. */
function drawWordmark(pdf, x, y, size) {
  const k = size / 1000
  const ops = []
  for (const [, op, numbers] of WORDMARK.path.matchAll(/([mlch])([-\d,]*)/g)) {
    const n = numbers ? numbers.split(',').map(v => Number(v) * k) : []
    for (let i = 0; i < n.length; i += 2) { n[i] += x; n[i + 1] += y }
    ops.push({ op, c: n })
  }
  pdf.setFillColor(pdf.getTextColor())
  pdf.path(ops).fill()
  return WORDMARK.width * k
}

const amountFormatter = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pesoValue = value => ({ peso: Number(value ?? 0) })
const pesoLabel = amount => '₱' + amountFormatter.format(Number(amount ?? 0))

/* ---------- Billing statement (the company template, 2027billingstatement.docx) ---------- */

// Positions below are the template's, in points from the top-left of a US Letter page.
// The template is set in Verdana; the PDF uses DejaVu Sans, a free font of the same design
// family (Verdana's license does not allow putting the font file on a public website).


const FONT = 'DejaVuSans'
const FONT_FILES = { normal: 'DejaVuSans.ttf', bold: 'DejaVuSans-Bold.ttf', italic: 'DejaVuSans-Oblique.ttf', bolditalic: 'DejaVuSans-BoldOblique.ttf' }

/** Reads a file from the site's public folder as base64 (fonts) or a data URL (images). */
async function loadPublic(path, as) {
  const response = await fetch(`${import.meta.env?.BASE_URL ?? '/'}${path}`)
  if (!response.ok) throw new Error(`Could not load ${path}`)
  const blob = await response.blob()
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
  return as === 'base64' ? String(dataUrl).split(',')[1] : dataUrl
}

let statementAssets
/** The statement's fonts and logo, loaded once per page visit. */
function loadStatementAssets() {
  statementAssets ??= Promise.all([
    Promise.all(Object.entries(FONT_FILES).map(async ([style, file]) => [style, file, await loadPublic(`fonts/${file}`, 'base64')])),
    loadPublic(LOGO_FILE).catch(() => null),
  ]).catch(error => { statementAssets = undefined; throw error })
  return statementAssets
}

/** How far the letterhead's text reaches past its left edge (the wordmark or the widest 8 pt line). */
function letterheadTextWidth(pdf) {
  pdf.setFont(FONT, 'normal').setFontSize(8)
  const floor = pdf.getTextWidth(COMPANY.floor) + pdf.getTextWidth(COMPANY.addressAfterFloor) + pdf.setFontSize(5).getTextWidth('th')
  pdf.setFontSize(8)
  const lines = [floor, pdf.getTextWidth(COMPANY.address), pdf.getTextWidth(COMPANY.phone) + pdf.getTextWidth(COMPANY.email), pdf.getTextWidth(COMPANY.tin)]
  return Math.max((WORDMARK.width / 1000) * 20, ...lines)
}

/**
 * The company letterhead from the template: logo, then the Century Gothic name and the
 * 8 pt address block. shift moves it sideways (0 = the statement's Letter page).
 */
function drawLetterhead(pdf, logo, shift = 0) {
  if (logo) pdf.addImage(logo, 'PNG', 212.8 + shift, 28.95, 84.5, 63.75)
  const textLeft = 306.4 + shift
  pdf.setTextColor(0).setDrawColor(0)
  drawWordmark(pdf, textLeft, 41.5, 20)
  pdf.setFont(FONT, 'normal').setFontSize(8)
  pdf.text(COMPANY.floor, textLeft, 57.7)
  const eleven = pdf.getTextWidth(COMPANY.floor)
  pdf.setFontSize(5).text('th', textLeft + eleven, 54.7)
  const th = pdf.getTextWidth('th')
  pdf.setFontSize(8).text(COMPANY.addressAfterFloor, textLeft + eleven + th, 57.7)
  pdf.text(COMPANY.address, textLeft, 69.0)
  pdf.text(COMPANY.phone, textLeft, 80.3)
  const emailX = textLeft + pdf.getTextWidth(COMPANY.phone)
  pdf.setTextColor(70, 120, 134).text(COMPANY.email, emailX, 80.3)
  pdf.setDrawColor(70, 120, 134).setLineWidth(0.4).line(emailX, 81.4, emailX + pdf.getTextWidth(COMPANY.email), 81.4)
  pdf.setTextColor(0).setDrawColor(0)
  pdf.text(COMPANY.tin, textLeft, 91.7)
}

/** A jsPDF document with the template's fonts registered. */
async function templatePdf(options) {
  const [fonts, logo] = await loadStatementAssets()
  const pdf = new jsPDF({ unit: 'pt', ...options })
  for (const [style, file, data] of fonts) { pdf.addFileToVFS(file, data); pdf.addFont(file, FONT, style) }
  return { pdf, logo }
}

/**
 * Writes runs of [text, style] from x, wrapping at maxWidth like a Word paragraph.
 * Returns the baseline of the last line written.
 */
function flow(pdf, parts, x, y, maxWidth, lineHeight) {
  let cursor = x
  let baseline = y
  for (const [value, style = 'normal'] of parts) {
    pdf.setFont(FONT, style)
    for (const word of String(value ?? '').split(/(?<= )/)) {
      const width = pdf.getTextWidth(word)
      if (cursor > x && cursor + pdf.getTextWidth(word.trimEnd()) > x + maxWidth) { cursor = x; baseline += lineHeight }
      const shown = cursor === x ? word.trimStart() : word
      pdf.text(shown, cursor, baseline)
      cursor += cursor === x ? pdf.getTextWidth(shown) : width
    }
  }
  return baseline
}

/**
 * Builds the billing statement to match the company's Word template: letterhead, title,
 * statement number and date, recipient, one table row per milestone, the VAT rows (amount net
 * of VAT and the 12% VAT, for statements that record it), total, payment terms,
 * and signatory. Cancelled and paid statements carry a stamp so a copy is never mistaken
 * for an open bill.
 * @param {object} statement  The invoices/{id} record (see types.js Invoice).
 * @param {string} [status]   Displayed status; 'Paid' or 'Cancelled' adds the stamp.
 * @returns {Promise<import('jspdf').jsPDF>}
 */
export async function buildStatementPdf(statement, status = statement.status) {
  const { pdf, logo } = await templatePdf({ format: 'letter' })

  const width = pdf.internal.pageSize.getWidth()
  const left = 42.6
  const right = 566.6
  const descRight = left + 354.15 // template columns: 7083 and 3396 twips
  const pad = 5.6
  const currency = currencyOf(statement)
  const items = statementItems(statement)
  const total = invoiceAmount(statement)
  const projectCost = Number(statement.deal_value) || null
  const days = Number.isFinite(statement.payment_days) ? statement.payment_days : (daysBetween(statement.issue_date, statement.due_date) ?? DEFAULT_TERM_DAYS)
  pdf.setProperties({ title: `Billing Statement ${statement.invoice_number ?? ''}`, author: COMPANY.name })
  pdf.setTextColor(0).setDrawColor(0).setLineWidth(0.5)

  // Letterhead: logo, then the company block (Century Gothic name, 8 pt details).
  drawLetterhead(pdf, logo)
  pdf.setFont(FONT, 'normal')

  // Title with one continuous rule, then statement number and date issued.
  pdf.setFontSize(22).text('BILLING STATEMENT', left, 124.9)
  pdf.setLineWidth(1.32).line(left, 128.2, right, 128.2)
  pdf.setFontSize(10)
  pdf.text(`Statement Number: ${statement.invoice_number ?? ''}`, left, 143.8)
  pdf.text(`Date Issued: ${longDate(statement.issue_date)}`, left, 157.9)

  // Recipient: contact name, position, and address (street and town, then city and country).
  const fields = addressFieldsOf(statement)
  const recipient = [
    [String(statement.contact_name || statement.client_name || '').toUpperCase(), 'bold'],
    [statement.contact_position || '', 'italic'],
    [[fields.address_street, fields.address_barangay].filter(Boolean).join(', '), 'normal'],
    [[fields.address_city, fields.address_country].filter(Boolean).join(', '), 'normal'],
  ].filter(([value]) => value)
  let y = 202.1
  for (const [value, style] of recipient) {
    pdf.setFont(FONT, style)
    for (const line of pdf.splitTextToSize(value, 360)) { pdf.text(line, left, y); y += 14.1 }
  }
  y += 14.1
  flow(pdf, [['Please find below our billing statement for '], [statement.deal_title || 'the project', 'bold'], [':']], left, y, right - left, 14.1)

  // Table: grey header, one row per milestone, grey total row. Borders 0.5 pt.
  const amountCenter = (descRight + right) / 2
  const header = top => {
    pdf.setLineWidth(0.5).setFillColor(217, 217, 217)
    pdf.rect(left, top, right - left, 13.1, 'FD')
    pdf.line(descRight, top, descRight, top + 13.1)
    pdf.setFont(FONT, 'bold').setFontSize(10)
    pdf.text('Description', (left + descRight) / 2, top + 10.6, { align: 'center' })
    pdf.text('Amount', amountCenter, top + 10.6, { align: 'center' })
    return top + 13.1
  }
  y = header(y + 11.9)
  const pageBottom = 742
  for (const item of items) {
    pdf.setFontSize(10)
    const lines = [[String(item.name || 'Milestone payment').toUpperCase(), 'bold']]
    pdf.setFont(FONT, 'normal')
    for (const line of pdf.splitTextToSize(String(item.description || ''), descRight - left - pad * 2)) if (line.trim()) lines.push([line, 'normal'])
    // Itemized one-time payment: each item with its price at the right of the description.
    for (const part of Array.isArray(item.line_items) ? item.line_items : []) {
      const price = formatCode(part.amount, currency)
      const wrapped = pdf.splitTextToSize(`• ${part.name || 'Item'}`, descRight - left - pad * 3 - pdf.getTextWidth(price))
      wrapped.forEach((line, i) => lines.push([i ? `   ${line}` : line, 'normal', i ? '' : price]))
    }
    lines.push(['', 'normal'])
    const share = Number(item.percentage)
    for (const line of pdf.splitTextToSize(share && projectCost ? `${share}% of Total Project Cost of: ${formatCode(projectCost, currency)}` : 'Milestone payment', descRight - left - pad * 2)) lines.push([line, 'normal'])
    const rowHeight = 10.8 + (lines.length - 1) * 12.2 + 2.4
    if (y + rowHeight > pageBottom) { pdf.addPage(); y = header(50) }
    pdf.setLineWidth(0.5).rect(left, y, right - left, rowHeight)
    pdf.line(descRight, y, descRight, y + rowHeight)
    lines.forEach(([value, style, price], i) => {
      if (value) pdf.setFont(FONT, style).text(value, left + pad, y + 10.8 + i * 12.2)
      if (price) pdf.setFont(FONT, 'normal').text(price, descRight - pad, y + 10.8 + i * 12.2, { align: 'right' })
    })
    pdf.setFont(FONT, 'bold')
    const amountLines = pdf.splitTextToSize(formatCode(item.amount, currency), right - descRight - pad * 2)
    const amountTop = y + rowHeight / 2 - ((amountLines.length - 1) * 12.2) / 2 + 3.6
    amountLines.forEach((line, i) => pdf.text(line, amountCenter, amountTop + i * 12.2, { align: 'center' }))
    y += rowHeight
  }
  // VAT rows: the amount net of VAT and the VAT itself, then the total (VAT included).
  const vat = statementVat(statement)
  const vatRows = vat ? [
    [vat.mode === 'inclusive' ? 'Amount Net of VAT' : 'Subtotal (VAT Exclusive)', vat.net],
    [`${vat.mode === 'inclusive' ? 'VAT' : 'Add: VAT'} (${Math.round(vat.rate * 100)}%)`, vat.vat],
  ] : []
  if (y + 12.5 * (vatRows.length + 1) > pageBottom) { pdf.addPage(); y = 50 }
  for (const [label, value] of vatRows) {
    pdf.setLineWidth(0.5).rect(left, y, right - left, 12.5)
    pdf.line(descRight, y, descRight, y + 12.5)
    pdf.setFont(FONT, 'normal').setFontSize(10)
    pdf.text(label, descRight - pad, y + 10.6, { align: 'right' })
    pdf.text(formatCode(value, currency), amountCenter, y + 10.6, { align: 'center' })
    y += 12.5
  }
  pdf.setFillColor(217, 217, 217).rect(left, y, right - left, 12.5, 'FD')
  pdf.line(descRight, y, descRight, y + 12.5)
  pdf.setFont(FONT, 'bold').setFontSize(10)
  pdf.text(vat ? 'Total Amount Due (VAT Inclusive)' : 'Total Amount Due', descRight - pad, y + 10.6, { align: 'right' })
  pdf.text(formatCode(total, currency), amountCenter, y + 10.6, { align: 'center' })
  y += 12.5

  // Payment terms and mode of payment, in a light grey box.
  const boxHeight = 118.8
  let boxTop = y + 12.5
  if (boxTop + boxHeight > pageBottom) { pdf.addPage(); boxTop = 50 }
  pdf.setFillColor(242, 242, 242).setLineWidth(0.5).rect(left, boxTop, right - left, boxHeight, 'FD')
  pdf.setFont(FONT, 'bold').setFontSize(10).text('Payment Terms & Mode of Payment', left + pad, boxTop + 11.0)
  pdf.setFontSize(8)
  let line = flow(pdf, [['Please settle the total amount payable within '], [termWords(days), 'bold'], [' from the date of this billing statement via either of the following options:']], left + pad, boxTop + 30.9, right - left - pad * 2 - 30, 11.4)
  const bullet = (parts, at) => { pdf.setFont(FONT, 'normal').setFontSize(10).text('•', 66.3, at); pdf.setFontSize(8); flow(pdf, parts, 84.3, at, right - 84.3 - pad, 11.3) }
  line += 21.2
  bullet([['Check Payment:', 'bold'], [' Please issue a check in the amount stated above payable to '], [COMPANY.name, 'bold'], ['.']], line)
  line += 21.3
  bullet([['Bank Transfer:', 'bold']], line)
  flow(pdf, [['Account Name: '], [COMPANY.bank.account, 'bold'], ['  |  Account Number: '], [COMPANY.bank.number, 'bold']], 84.3, line + 11.2, right - 84.3, 11.3)
  flow(pdf, [['Bank: '], [COMPANY.bank.bank, 'bold'], ['  |  Swift Code: '], [COMPANY.bank.swift, 'bold']], 84.3, line + 22.7, right - 84.3, 11.3)

  // Signatory: at the template's place near the foot of a one-page statement; on a longer
  // statement, just below the payment box.
  let signTop = pdf.getNumberOfPages() === 1 ? Math.max(672.0, boxTop + boxHeight + 50) : boxTop + boxHeight + 50
  if (signTop + 30 > 760) { pdf.addPage(); signTop = 80 }
  pdf.setFontSize(10)
  pdf.setFont(FONT, 'bold').text(COMPANY.signatory[0], left, signTop)
  pdf.setFont(FONT, 'italic').text(COMPANY.signatory[1], left, signTop + 14.0)
  pdf.setFont(FONT, 'normal').text(COMPANY.signatory[2], left, signTop + 28.2)

  // A clear stamp on copies that are no longer open bills.
  if (status === 'Cancelled' || status === 'Paid') {
    const stamp = status === 'Cancelled' ? 'CANCELLED' : 'PAID'
    const color = status === 'Cancelled' ? [190, 30, 30] : [40, 110, 40]
    pdf.setPage(1)
    pdf.saveGraphicsState()
    pdf.setGState(new pdf.GState({ opacity: 0.18 }))
    pdf.setTextColor(...color).setFont(FONT, 'bold').setFontSize(96)
    pdf.text(stamp, width / 2, 470, { align: 'center', angle: 25 })
    pdf.restoreGraphicsState()
    pdf.setTextColor(...color).setFontSize(9).setFont(FONT, 'bold')
    const note = status === 'Paid'
      ? `PAID${statement.payment_reference ? ` – reference ${statement.payment_reference}` : ''}`
      : 'CANCELLED – this billing statement is void and should not be paid.'
    pdf.text(note, right, 150, { align: 'right' })
    pdf.setTextColor(0)
  }
  return pdf
}

/**
 * Builds the statement PDF and saves it as Billing-Statement-<number>.pdf.
 * @param {object} statement
 * @param {string} [status]
 * @returns {Promise<void>}
 */
export async function downloadStatementPdf(statement, status) {
  const pdf = await buildStatementPdf(statement, status)
  pdf.save(`Billing-Statement-${statement.invoice_number || 'draft'}.pdf`)
}

/* ---------- Report PDFs (same letterhead, font, and table style as the statement) ---------- */

// Characters the bundled DejaVu Sans subset can draw; anything else prints as "?".
const printable = value => String(value ?? '').replace(/[^\x20-\x7E\u00A0-\u00FF₱–—•‘’“”…€]/g, '?')
const reportDate = () => new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Manila', year: 'numeric', month: 'long', day: 'numeric' })

/**
 * A landscape A4 report: letterhead, title and summary line, then a table that continues
 * across pages, with "Page n of m" footers. columnLayout is [label, width?, align?] per column
 * (the last column without a width takes the remaining space).
 */
async function buildReportPdf({ title, summary, empty, columnLayout, rows }) {
  const { pdf, logo } = await templatePdf({ format: 'a4', orientation: 'landscape' })
  const width = pdf.internal.pageSize.getWidth()
  const height = pdf.internal.pageSize.getHeight()
  const left = 42.6
  const right = width - 42.6
  const pad = 5.6
  const textSize = 9
  const lineHeight = 11.6
  const headerHeight = 15
  const pageBottom = height - 42
  let x = left
  const columns = columnLayout.map(([label, fixedWidth, align = 'left']) => {
    const columnWidth = fixedWidth ?? right - x
    const column = { label, left: x, width: columnWidth, align, x: align === 'right' ? x + columnWidth - pad : x + pad }
    x += columnWidth
    return column
  })

  // Grey header row with 0.5 pt borders, as in the statement's item table.
  function tableHeader(top) {
    pdf.setLineWidth(0.5).setDrawColor(0).setFillColor(217, 217, 217)
    pdf.rect(left, top, right - left, headerHeight, 'FD')
    pdf.setFont(FONT, 'bold').setFontSize(textSize).setTextColor(0)
    for (const column of columns) {
      if (column.left > left) pdf.line(column.left, top, column.left, top + headerHeight)
      pdf.text(column.label, column.x, top + 10.8, { align: column.align })
    }
    pdf.setFont(FONT, 'normal')
    return top + headerHeight
  }

  pdf.setProperties({ title: `EACOMM ${title.toLowerCase()}`, author: COMPANY.name })
  // Letterhead in the top-right corner, its right edge in line with the table.
  drawLetterhead(pdf, logo, right - 306.4 - letterheadTextWidth(pdf))
  pdf.setFont(FONT, 'normal').setFontSize(22).setTextColor(0)
  pdf.text(title.toUpperCase(), left, 124.9)
  pdf.setLineWidth(1.32).line(left, 128.2, right, 128.2)
  pdf.setFontSize(10)
  pdf.text(printable(summary), left, 143.8)
  pdf.text(`Date Generated: ${reportDate()}`, left, 157.9)
  let y = tableHeader(172)
  if (!rows.length) {
    pdf.setLineWidth(0.5).rect(left, y, right - left, 22)
    pdf.setFont(FONT, 'italic').setFontSize(textSize).text(empty, left + pad, y + 14)
  }

  for (const values of rows) {
    pdf.setFont(FONT, 'normal').setFontSize(textSize)
    const cellLines = columns.map((column, i) => {
      const raw = values[i]
      if (raw && typeof raw === 'object' && 'peso' in raw) return [pesoLabel(raw.peso)]
      if (raw && typeof raw === 'object' && 'code' in raw) return [printable(raw.code)]
      const value = String(raw ?? '').replace(/\s+/g, ' ').trim()
      return pdf.splitTextToSize(printable(value || '-'), column.width - 2 * pad)
    })
    const rowHeight = Math.max(...cellLines.map(lines => lines.length)) * lineHeight + 2 * pad - 2
    if (y + rowHeight > pageBottom) { pdf.addPage(); y = tableHeader(42) }
    pdf.setLineWidth(0.5).setDrawColor(0).rect(left, y, right - left, rowHeight)
    for (const [i, column] of columns.entries()) {
      if (column.left > left) pdf.line(column.left, y, column.left, y + rowHeight)
      pdf.text(cellLines[i], column.x, y + pad + 7.4, { align: column.align, lineHeightFactor: lineHeight / textSize })
    }
    y += rowHeight
  }

  const pageCount = pdf.getNumberOfPages()
  for (let page = 1; page <= pageCount; page++) {
    pdf.setPage(page).setFont(FONT, 'normal').setFontSize(8).setTextColor(0)
    pdf.text(`${COMPANY.name} · ${title}`, left, height - 22)
    pdf.text(`Page ${page} of ${pageCount}`, right, height - 22, { align: 'right' })
  }
  return pdf
}

const amountCell = (value, currency) => (currency === 'USD' ? { code: formatCode(value, 'USD') } : pesoValue(value))
const rateSummary = (rate, records) => (records.some(record => currencyOf(record) === 'USD') ? ` · USD at ₱${Number(rate).toFixed(2)} per US$1` : '')

/**
 * Billing statements report PDF: one row per statement with its amount and the PHP equivalent
 * (the PHP amount recorded at payment, otherwise today's rate).
 * @param {object[]} statements
 * @param {{ filter?: string, client?: string, statusFor?: (statement: object) => string, rate?: number, archived?: boolean }} [options]
 *        filter is the status filter shown in the summary; client the one client shown, if any; rate is the USD → PHP rate.
 * @returns {Promise<import('jspdf').jsPDF>}
 */
export function buildInvoicesPdf(statements, { filter = 'All', client, statusFor = statement => statement.status, rate, archived = false } = {}) {
  const noun = archived ? 'archived billing statement' : 'billing statement'
  const count = `${statements.length} ${noun}${statements.length === 1 ? '' : 's'}`
  return buildReportPdf({
    title: archived ? 'Archived billing statements' : 'Billing statements',
    summary: `${archived ? 'Archived · ' : ''}${client ? `${client} · ` : ''}${filter === 'All' ? 'All statuses' : filter} · ${count}${rateSummary(rate, statements)}`,
    empty: archived ? 'No archived billing statements to export.' : filter === 'All' ? 'No billing statements to export.' : 'No billing statements match this filter.',
    columnLayout: [
      ['Statement no.', 84], ['Client', 116], ['Project', 124], ['Issued', 74], ['Due', 74],
      ['Amount', 96, 'right'], ['In PHP', 90, 'right'], ['Status'],
    ],
    rows: statements.map(statement => {
      const amount = invoiceAmount(statement)
      const currency = currencyOf(statement)
      const php = Number.isFinite(statement.amount_php) ? statement.amount_php : toPhp(amount, currency, rate)
      return [
        statement.invoice_number, statement.client_name, statement.deal_title ?? statement.project,
        formatDate(statement.issue_date), formatDate(statement.due_date),
        amountCell(amount, currency), pesoValue(php), statusFor(statement),
      ]
    }),
  })
}

/** Builds the billing statements report and saves it. Same arguments as buildInvoicesPdf. */
export async function downloadInvoicesPdf(statements, options) {
  ;(await buildInvoicesPdf(statements, options)).save(options?.archived ? 'eacomm-archived-billing-statements.pdf' : 'eacomm-billing-statements.pdf')
}

/**
 * Sales pipeline report PDF: deal, client, stage, value and value in PHP.
 * @param {object[]} deals
 * @param {number} rate  USD → PHP rate.
 * @param {string} [period]  The period shown in the summary, e.g. 'Year-to-Date'.
 * @returns {Promise<import('jspdf').jsPDF>}
 */
export function buildDealsPdf(deals, rate, period) {
  return buildReportPdf({
    title: 'Sales pipeline report',
    summary: `${period ? `${period} · ` : ''}${deals.length} ${deals.length === 1 ? 'deal' : 'deals'}${rateSummary(rate, deals)}`,
    empty: 'No deals to export.',
    columnLayout: [['Deal', 240], ['Client', 190], ['Stage', 110], ['Value', 110, 'right'], ['In PHP', undefined, 'right']],
    rows: deals.map(deal => {
      const value = Number(deal.value)
      const known = deal.value != null && deal.value !== '' && Number.isFinite(value)
      const currency = currencyOf(deal)
      return [
        deal.title, deal.client_name, deal.stage,
        known ? amountCell(value, currency) : '-',
        known ? pesoValue(toPhp(value, currency, rate)) : '-',
      ]
    }),
  })
}

/** Builds the sales pipeline report and saves it as eacomm-sales-report.pdf. */
export async function downloadDealsPdf(deals, rate, period) {
  ;(await buildDealsPdf(deals, rate, period)).save('eacomm-sales-report.pdf')
}
