// End-to-end check of the whole billing lifecycle, using the app's own service code against the
// local emulators under the real security rules: client → deal → milestones → billing statement
// → cancel → reissue → paid. Run with `npm run test:rules` (it runs after the rules tests).

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { resetEmulators, createUser, seed } from './emulator.mjs'

// The app's Firebase setup reads this to connect to the emulators instead of the live project.
process.env.CRM_EMULATOR = '1'
const { auth, db } = await import('../src/firebase/config.js')
const { signInWithEmailAndPassword, signOut } = await import('firebase/auth')
const { collection, doc, getDoc, getDocs, query, where, setLogLevel } = await import('firebase/firestore')
const deals = await import('../src/services/deals.js')
const milestones = await import('../src/services/milestones.js')
const billing = await import('../src/services/billing.js')
const { manilaToday } = await import('../src/lib/format.js')
const { addDays } = await import('../src/lib/statements.js')
const { PASSWORD } = await import('./emulator.mjs')

setLogLevel('silent')
const signInAs = async email => {
  await signOut(auth)
  const { user } = await signInWithEmailAndPassword(auth, email, PASSWORD)
  return user
}
const read = async path => (await getDoc(doc(db, path))).data()

let ids
before(async () => {
  await resetEmulators()
  ids = {
    admin: await createUser('admin@eacomm.test', { role: 'admin', name: 'Admin' }),
    rep: await createUser('rep@eacomm.test', { name: 'Rep One' }),
  }
  await seed('clients/acme', {
    company_name: 'Acme Corp', owner_uid: ids.rep, archived: false, total_billed_php: 0, tin: '123-456-789-000',
    address_street: '1 Main St.', address_barangay: 'Bagumbayan', address_city: 'Quezon City', address_country: 'Philippines',
    contacts: [{ id: 'c1', name: 'Ana Cruz', position: 'CFO', email: 'ana@acme.test', phone: '', is_primary: true }],
  })
})
after(async () => { await signOut(auth); await resetEmulators() })

test('a USD deal goes from lead to fully paid, with a cancelled statement on the way', async () => {
  const rep = await signInAs('rep@eacomm.test')
  const author = { uid: rep.uid, name: 'Rep One' }

  // 1. The rep adds a USD deal and wins it; the move is logged.
  const dealId = await deals.saveDeal({ data: {
    title: 'Export portal', client_id: 'acme', client_name: 'Acme Corp', value: 10000, currency: 'USD',
    stage: 'Proposal Sent', probability: 60, expected_close: addDays(manilaToday(), 10), assigned_to: rep.uid, assignee_name: 'Rep One',
  }, author })
  let deal = { ...(await read(`deals/${dealId}`)), id: dealId }
  assert.equal(deals.stageMoveProblem({ ...deal, value: 0 }, 'Closed Won'), 'Enter the deal value before marking it Closed Won.')
  await deals.moveDeal(deal, 'Closed Won', author)
  await deals.addNote(dealId, 'Client signed the contract.', author)
  deal = { ...(await read(`deals/${dealId}`)), id: dealId }
  assert.equal(deal.stage, 'Closed Won')
  const log = (await getDocs(collection(db, 'deals', dealId, 'activity'))).docs.map(entry => entry.data())
  assert.deepEqual(log.map(entry => entry.type).sort(), ['note', 'stage'])

  // 2. Milestone payments: 30% and 70%, with descriptions, in the deal's currency.
  await milestones.createSchedule(deal, [
    { name: 'Downpayment', description: 'Upon contract signing', percentage: 30, amount: 3000, due_date: manilaToday(), status: 'Ready to Invoice' },
    { name: 'Turnover', description: 'Upon go-live', percentage: 70, amount: 7000, due_date: addDays(manilaToday(), 30), status: 'Pending' },
  ])
  const scheduled = (await getDocs(query(collection(db, 'milestones'), where('assigned_to', '==', rep.uid)))).docs.map(m => ({ ...m.data(), id: m.id }))
  assert.equal(scheduled.length, 2)
  assert.ok(scheduled.every(m => m.currency === 'USD'))
  assert.match(deals.stageMoveProblem(deal, 'Lead', { milestoneCount: 2 }), /stays Closed Won/)
  const turnover = scheduled.find(m => m.name === 'Turnover')
  await milestones.changeMilestoneStatus(turnover.id, 'Ready to Invoice')

  // 3. One statement for both milestones, due in 20 days.
  const dueDate = addDays(manilaToday(), 20)
  const first = await billing.createStatement({ dealId, milestoneIds: scheduled.map(m => m.id), dueDate, user: rep })
  let statement = await read(`invoices/${first.id}`)
  assert.equal(statement.status, 'Issued')
  assert.equal(statement.amount, 10000)
  // VAT inclusive by default: the 10,000 already contains 12% VAT.
  assert.equal(statement.vat_mode, 'inclusive')
  assert.equal(statement.vat_net, 8928.57)
  assert.equal(statement.vat_amount, 1071.43)
  assert.equal(statement.currency, 'USD')
  assert.equal(statement.payment_days, 20)
  assert.deepEqual(statement.items.map(item => item.name), ['Downpayment', 'Turnover'])
  assert.equal(statement.contact_name, 'Ana Cruz')
  assert.equal(statement.address_city, 'Quezon City')
  for (const m of scheduled) assert.equal((await read(`milestones/${m.id}`)).status, 'Invoiced')

  // 4. A mistake: the rep cancels it, and both milestones can be billed again.
  await billing.cancelStatement({ statement: { id: first.id }, user: rep })
  assert.equal((await read(`invoices/${first.id}`)).status, 'Cancelled')
  for (const m of scheduled) assert.equal((await read(`milestones/${m.id}`)).status, 'Ready to Invoice')
  await assert.rejects(billing.cancelStatement({ statement: { id: first.id }, user: rep }), /Only issued/)

  // 5. Reissued with the next number, VAT exclusive (12% added). The rep cannot mark it paid.
  const second = await billing.createStatement({ dealId, milestoneIds: scheduled.map(m => m.id), dueDate, vatMode: 'exclusive', user: rep })
  statement = await read(`invoices/${second.id}`)
  assert.equal(statement.vat_mode, 'exclusive')
  assert.equal(statement.vat_net, 10000)
  assert.equal(statement.vat_amount, 1200)
  assert.equal(statement.amount, 11200)
  await assert.rejects(billing.createStatement({ dealId, milestoneIds: [], dueDate, vatMode: 'zero', user: rep }))
  assert.notEqual(second.number, first.number)
  await assert.rejects(billing.markPaid({ statement: { id: second.id }, usdRate: 58, user: rep }))

  // 6. An administrator marks it paid: statement and milestones Paid, client total grows in PHP.
  const admin = await signInAs('admin@eacomm.test')
  await billing.markPaid({ statement: { id: second.id }, paymentReference: 'OR-2001', usdRate: 58, user: admin })
  statement = await read(`invoices/${second.id}`)
  assert.equal(statement.status, 'Paid')
  assert.equal(statement.amount_php, 649600)
  for (const m of scheduled) assert.equal((await read(`milestones/${m.id}`)).status, 'Paid')
  assert.equal((await read('clients/acme')).total_billed_php, 649600)
  await assert.rejects(billing.cancelStatement({ statement: { id: second.id }, user: admin }), /Only issued/)
})
