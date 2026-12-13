// Firestore read benchmark: opens the app's own live listeners (subscribeToWorkspace) against
// the local emulators, under the real security rules, with about a year of records, and counts
// the documents each query returns. Firestore bills one read per document a query returns (one
// for an empty result), so this is what one sign-in costs. The test then projects a busy day
// and checks it against the free Spark plan's 50,000 reads a day, and checks that every
// composite query a sales rep runs has its index in firestore.indexes.json.
// Run with `npm run test:reads`; it prints a report.

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resetEmulators, createUser, seed, PASSWORD } from './emulator.mjs'

process.env.CRM_EMULATOR = '1'
const { auth, db } = await import('../src/firebase/config.js')
const { signInWithEmailAndPassword, signOut } = await import('firebase/auth')
const { collection, doc, getDoc, onSnapshot, query, setLogLevel, updateDoc, where, Timestamp } = await import('firebase/firestore')
const { subscribeToWorkspace, CLOSED_DEAL_DAYS } = await import('../src/services/workspace.js')

setLogLevel('silent')

/** Free Spark plan limit. */
const DAILY_FREE_READS = 50_000

/**
 * About a year of EACOMM records. The team is 2 administrators and 5 sales representatives.
 * Deals: 40 open, 20 closed in the last 60 days (on the board), 180 closed earlier (off it).
 */
const SIZE = { clients: 120, openDeals: 40, recentClosed: 20, olderClosed: 180, milestonesPerWon: 3, statements: 300 }

/**
 * A busy day: every person opens the app 4 times (each fresh load re-reads its listeners),
 * the team makes 150 changes, and each change reaches the 7 people who have the app open.
 */
const DAY = { opensPerPerson: 4, changes: 150, openSessions: 7 }

const DAY_MS = 24 * 60 * 60 * 1000
const ids = { admins: [], reps: [] }

/** Seeds in parallel batches, so about 1,300 documents take seconds. */
async function seedAll(entries) {
  for (let start = 0; start < entries.length; start += 50) {
    await Promise.all(entries.slice(start, start + 50).map(([path, data]) => seed(path, data)))
  }
}

before(async () => {
  await resetEmulators()
  ids.admins.push(await createUser('admin@eacomm.test', { role: 'admin', name: 'Admin' }))
  ids.admins.push(await createUser('admin2@eacomm.test', { role: 'admin', name: 'Admin Two' }))
  for (let n = 1; n <= 5; n++) ids.reps.push(await createUser(`rep${n}@eacomm.test`, { name: `Rep ${n}` }))

  const entries = []
  const rep = n => ids.reps[n % ids.reps.length]
  for (let n = 0; n < SIZE.clients; n++) {
    entries.push([`clients/c${n}`, { company_name: `Client ${n}`, industry: 'Software', owner_uid: rep(n), archived: false, total_billed_php: 0, contacts: [] }])
  }
  const now = Date.now()
  const deal = (id, n, fields) => entries.push([`deals/${id}`, {
    title: `Deal ${id}`, client_id: `c${n % SIZE.clients}`, client_name: `Client ${n % SIZE.clients}`,
    value: 100000, currency: 'PHP', probability: 50, expected_close: '2027-01-15', assigned_to: rep(n), archived: false, ...fields,
  }])
  let n = 0
  const won = []
  for (let i = 0; i < SIZE.openDeals; i++, n++) deal(`open${i}`, n, { stage: ['Lead', 'Qualified', 'Proposal Sent'][i % 3] })
  for (let i = 0; i < SIZE.recentClosed; i++, n++) {
    deal(`recent${i}`, n, { stage: 'Closed Won', probability: 100, closed_at: Timestamp.fromMillis(now - (i + 1) * 2 * DAY_MS).toDate() })
    won.push([`recent${i}`, n])
  }
  for (let i = 0; i < SIZE.olderClosed; i++, n++) {
    const stage = i % 4 === 0 ? 'Closed Lost' : 'Closed Won'
    deal(`old${i}`, n, { stage, probability: stage === 'Closed Won' ? 100 : 0, closed_at: Timestamp.fromMillis(now - (CLOSED_DEAL_DAYS + 5 + i) * DAY_MS).toDate() })
    if (stage === 'Closed Won') won.push([`old${i}`, n])
  }
  let m = 0
  for (const [dealId, dealN] of won) {
    for (let k = 0; k < SIZE.milestonesPerWon; k++, m++) {
      entries.push([`milestones/m${m}`, { deal_id: dealId, client_id: `c${dealN % SIZE.clients}`, assigned_to: rep(dealN), name: `Payment ${k + 1}`, percentage: 33, amount: 33000, currency: 'PHP', due_date: '2026-12-31', status: 'Paid', invoice_id: null, archived: false }])
    }
  }
  for (let s = 0; s < SIZE.statements; s++) {
    entries.push([`invoices/s${s}`, { invoice_number: `2026-01-${String(s).padStart(3, '0')}`, deal_id: won[s % won.length][0], assigned_to: rep(won[s % won.length][1]), status: 'Paid', total: 33000, currency: 'PHP', issue_date: '2026-06-01', due_date: '2026-06-16', archived: false }])
  }
  await seedAll(entries)
})

after(async () => {
  await signOut(auth)
})

/**
 * Signs in, reads the profile (as App.jsx does), opens the workspace listeners, and waits for
 * every first snapshot. Returns the reads per listener: one per document, one for an empty result.
 */
async function measureSignIn(email) {
  await signOut(auth)
  const { user } = await signInWithEmailAndPassword(auth, email, PASSWORD)
  const profile = (await getDoc(doc(db, 'users', user.uid))).data()
  const isAdmin = profile.role === 'admin'
  const expected = ['clients', 'deals', 'milestones', 'invoices', ...(isAdmin ? ['users'] : [])]
  const reads = { profile: 1 }
  // A listener may answer first from the local cache (for example, users holds only the profile
  // just read), then again with the server's result. Keep the latest count per listener and stop
  // once every listener has answered and nothing has changed for a second.
  await new Promise((resolve, reject) => {
    let quiet
    const stop = subscribeToWorkspace({
      isAdmin, uid: user.uid,
      onRecords: (name, records) => {
        reads[name] = Math.max(1, records.length)
        clearTimeout(quiet)
        if (expected.every(key => key in reads)) quiet = setTimeout(() => { stop(); resolve() }, 1000)
      },
      onError: (name, error) => { clearTimeout(quiet); stop(); reject(new Error(`${name}: ${error.code || error.message}`)) },
    })
  })
  return { isAdmin, reads, total: Object.values(reads).reduce((sum, value) => sum + value, 0) }
}

const results = {}

test('one sign-in reads only what the person may see, with the 60-day board cap', async () => {
  results.admin = await measureSignIn('admin@eacomm.test')
  results.rep = await measureSignIn('rep1@eacomm.test')

  const wonCount = SIZE.recentClosed + SIZE.olderClosed - SIZE.olderClosed / 4
  // The board skips the 180 deals closed more than 60 days ago.
  assert.equal(results.admin.reads.deals, SIZE.openDeals + SIZE.recentClosed)
  assert.equal(results.admin.reads.milestones, wonCount * SIZE.milestonesPerWon)
  // A rep gets only their own deals, payments and statements (one fifth here).
  assert.equal(results.rep.reads.deals, (SIZE.openDeals + SIZE.recentClosed) / 5)
  assert.ok(results.rep.total < results.admin.total / 2)
})

test('one change re-sends only the changed document to an open listener', async () => {
  await signOut(auth)
  await signInWithEmailAndPassword(auth, 'admin@eacomm.test', PASSWORD)
  // The same query as the board's open-deals listener; docChanges() lists what Firestore re-sent.
  const openDeals = query(collection(db, 'deals'), where('stage', 'in', ['Lead', 'Qualified', 'Proposal Sent']))
  const sent = []
  await new Promise((resolve, reject) => {
    const stop = onSnapshot(openDeals, snapshot => {
      sent.push(snapshot.docChanges().length)
      if (sent.length === 1) updateDoc(doc(db, 'deals', 'open0'), { probability: 70 }).catch(reject)
      else { stop(); resolve() }
    }, reject)
  })
  assert.equal(sent[0], SIZE.openDeals) // first snapshot: every open deal
  assert.equal(sent[1], 1) // after the edit: only that deal
  results.perChange = sent[1]
})

test('a busy day stays well under the free 50,000 reads', () => {
  const people = { admins: ids.admins.length, reps: ids.reps.length }
  const opens = (people.admins * results.admin.total + people.reps * results.rep.total) * DAY.opensPerPerson
  const changes = DAY.changes * DAY.openSessions * results.perChange
  const daily = opens + changes
  results.daily = daily

  const row = (label, admin, rep) => `  ${label.padEnd(20)}${String(admin).padStart(8)}${String(rep).padStart(8)}`
  const keys = ['profile', 'clients', 'deals', 'milestones', 'invoices', 'users']
  console.log([
    '',
    `Read benchmark: ${SIZE.clients} clients, ${SIZE.openDeals + SIZE.recentClosed + SIZE.olderClosed} deals, ${results.admin.reads.milestones} payments, ${SIZE.statements} statements`,
    row('Reads per sign-in', 'Admin', 'Rep'),
    ...keys.map(key => row(key, results.admin.reads[key] ?? '-', results.rep.reads[key] ?? '-')),
    row('Total', results.admin.total, results.rep.total),
    '',
    `  Busy day: ${people.admins} admins + ${people.reps} reps x ${DAY.opensPerPerson} opens = ${opens.toLocaleString('en-US')} reads`,
    `            ${DAY.changes} changes x ${DAY.openSessions} open sessions     = ${changes.toLocaleString('en-US')} reads`,
    `            total ${daily.toLocaleString('en-US')} of ${DAILY_FREE_READS.toLocaleString('en-US')} free reads (${Math.round((daily / DAILY_FREE_READS) * 100)}%)`,
    '',
  ].join('\n'))

  assert.ok(daily < DAILY_FREE_READS / 2, `projected ${daily} reads a day; keep it under half the free limit`)
})

test('every composite query a sales rep runs has its index', () => {
  // Reps' deal listeners combine an equality on assigned_to with a filter on another field;
  // Firestore refuses such queries in production without a composite index (the emulator does not check).
  const { indexes } = JSON.parse(readFileSync(new URL('../firestore.indexes.json', import.meta.url), 'utf8'))
  const has = (collection, fields) => indexes.some(index => index.collectionGroup === collection
    && index.fields.map(field => field.fieldPath).join(',') === fields.join(','))
  assert.ok(has('deals', ['assigned_to', 'stage']), 'deals: assigned_to + stage (open deals on the board)')
  assert.ok(has('deals', ['assigned_to', 'closed_at']), 'deals: assigned_to + closed_at (deals closed in the last 60 days)')
})
