// Reporting periods (src/lib/period.js): Year-to-Date, this month and all time, in Manila days.
import test from 'node:test'
import assert from 'node:assert/strict'
import { closedDealsSince, dealInPeriod, periodStart, statementInPeriod } from '../src/lib/period.js'

const at = iso => ({ toDate: () => new Date(iso) })

test('periods start on 1 January, the 1st of the month, or never', () => {
  assert.equal(periodStart('ytd', '2026-12-14'), '2026-01-01')
  assert.equal(periodStart('month', '2026-12-14'), '2026-12-01')
  assert.equal(periodStart('all', '2026-12-14'), null)
})

test('a statement belongs to the period it was issued in', () => {
  assert.ok(statementInPeriod({ issue_date: '2026-01-01' }, '2026-01-01'))
  assert.ok(!statementInPeriod({ issue_date: '2025-12-31' }, '2026-01-01'))
  assert.ok(statementInPeriod({ issue_date: '2025-12-31' }, null))
})

test('a deal belongs to the period it was created or closed in (Manila time)', () => {
  const start = '2026-01-01'
  assert.ok(dealInPeriod({ created_at: at('2026-03-01T00:00:00Z') }, start))
  assert.ok(dealInPeriod({ created_at: at('2025-06-01T00:00:00Z'), closed_at: at('2026-02-01T00:00:00Z') }, start))
  assert.ok(!dealInPeriod({ created_at: at('2025-06-01T00:00:00Z') }, start))
  // 31 Dec 2025 17:00 UTC is already 1 Jan 2026 in Manila.
  assert.ok(dealInPeriod({ created_at: at('2025-12-31T17:00:00Z') }, start))
  assert.ok(dealInPeriod({ expected_close: '2026-05-01' }, start))
  assert.ok(dealInPeriod({ title: 'No dates' }, start))
})

test('closed deals load from 1 January, or 60 days back if that is earlier, or all', () => {
  const now = Date.parse('2026-12-14T02:00:00Z')
  assert.equal(closedDealsSince(['ytd'], 60, now), Date.parse('2026-01-01T00:00:00+08:00'))
  const january = Date.parse('2026-01-10T02:00:00Z')
  assert.equal(closedDealsSince(['ytd'], 60, january), january - 60 * 86400000)
  assert.equal(closedDealsSince(['ytd', 'all'], 60, now), null)
})
