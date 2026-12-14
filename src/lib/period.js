// Reporting periods for the dashboards' totals: Year-to-Date (the default), this month, or
// all time, in the Manila calendar. Pure helpers, no Firestore access.
import { manilaToday } from './format.js'

/** [value, label] for each period the dashboards offer. */
export const PERIODS = [['ytd', 'Year-to-Date'], ['month', 'This month'], ['all', 'All time']]
/** The Sales Pipeline offers these two. */
export const PIPELINE_PERIODS = [['ytd', 'Year-to-Date'], ['all', 'All time']]

/** The label of a period value ('ytd' → 'Year-to-Date'). */
export const periodLabel = period => PERIODS.find(([value]) => value === period)?.[1] ?? 'All time'

/**
 * First day of the period as 'YYYY-MM-DD' (Manila), or null for all time.
 * @param {'ytd'|'month'|'all'} period
 * @param {string} [today]  'YYYY-MM-DD'; defaults to today in Manila.
 */
export function periodStart(period, today = manilaToday()) {
  if (period === 'ytd') return `${today.slice(0, 4)}-01-01`
  if (period === 'month') return `${today.slice(0, 7)}-01`
  return null
}

/** 'YYYY-MM-DD' (Manila) of a date string, Firestore Timestamp or Date; null if unknown. */
export function dayString(value) {
  if (value == null || value === '') return null
  if (typeof value === 'string') return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null
  const date = value?.toDate?.() ?? (value instanceof Date ? value : new Date(value))
  return Number.isFinite(date?.getTime?.()) ? manilaToday(date) : null
}

const onOrAfter = (value, start) => {
  const day = dayString(value)
  return day !== null && day >= start
}

/** A billing statement belongs to the period it was issued in. */
export const statementInPeriod = (statement, start) => start === null || onOrAfter(statement?.issue_date, start)

/**
 * A deal belongs to the period if it was created or closed in it. A deal with neither date
 * (older records) falls back to its expected close date, and is kept if it has no date at all.
 */
export function dealInPeriod(deal, start) {
  if (start === null) return true
  const known = [deal?.created_at, deal?.closed_at].filter(value => dayString(value) !== null)
  if (known.length) return known.some(value => onOrAfter(value, start))
  const fallback = deal?.expected_close ?? deal?.updated_at
  return dayString(fallback) === null || onOrAfter(fallback, start)
}

/**
 * How far back closed deals must be loaded for these periods, as epoch milliseconds (null = all).
 * Never later than `minimumDays` ago, so recent closed deals stay on the board.
 * @param {Array<'ytd'|'month'|'all'>} periods
 */
export function closedDealsSince(periods, minimumDays, now = Date.now()) {
  if (periods.includes('all')) return null
  const recent = now - minimumDays * 24 * 60 * 60 * 1000
  const starts = periods.map(period => periodStart(period, manilaToday(new Date(now)))).filter(Boolean)
  const earliest = starts.length ? Math.min(...starts.map(day => Date.parse(`${day}T00:00:00+08:00`))) : recent
  return Math.min(earliest, recent)
}
