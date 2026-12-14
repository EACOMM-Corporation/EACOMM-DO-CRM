// Security rules tests. Run with `npm run test:rules`, which starts the Auth and Firestore
// emulators, runs this file, and shuts them down. Nothing here touches the live database.

import { test, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { collection, addDoc, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc, writeBatch } from 'firebase/firestore'
import { resetEmulators, createAccount, createUser, clientFor, closeClients, seed } from './emulator.mjs'

const allowed = async promise => { await promise }
const denied = async promise => {
  await assert.rejects(promise, error => error?.code === 'permission-denied', 'expected the rules to deny this')
}

let ids
let admin, rep, otherRep

before(async () => { await resetEmulators() })
after(async () => { await closeClients(); await resetEmulators() })

beforeEach(async () => {
  await closeClients()
  await resetEmulators()
  ids = {
    admin: await createUser('admin@eacomm.test', { role: 'admin', name: 'Admin' }),
    rep: await createUser('rep@eacomm.test', { name: 'Rep One' }),
    otherRep: await createUser('rep2@eacomm.test', { name: 'Rep Two' }),
    inactive: await createUser('former@eacomm.test', { active: false }),
  }
  await seed('clients/acme', { company_name: 'Acme Corp', owner_uid: ids.rep, archived: false, total_billed_php: 0 })
  await seed('deals/rep-deal', { title: 'Website', client_id: 'acme', stage: 'Qualified', value: 100000, assigned_to: ids.rep })
  await seed('deals/won-deal', { title: 'ERP', client_id: 'acme', stage: 'Closed Won', value: 200000, assigned_to: ids.rep })
  await seed('deals/other-deal', { title: 'Other rep deal', client_id: 'acme', stage: 'Lead', value: 5000, assigned_to: ids.otherRep })
  admin = await clientFor('admin@eacomm.test')
  rep = await clientFor('rep@eacomm.test')
  otherRep = await clientFor('rep2@eacomm.test')
})

/* ---------- Sign-in and access ---------- */

test('signed-out visitors cannot read anything', async () => {
  const anonymous = await clientFor(null)
  await denied(getDoc(doc(anonymous, 'clients/acme')))
  await denied(getDoc(doc(anonymous, 'deals/rep-deal')))
})

test('a Google account that was not added to the CRM cannot read or write CRM data', async () => {
  const uid = await createAccount('stranger@gmail.test', { verified: true })
  const stranger = await clientFor('stranger@gmail.test')
  await denied(getDoc(doc(stranger, 'clients/acme')))
  await denied(getDoc(doc(stranger, 'deals/rep-deal')))
  await denied(addDoc(collection(stranger, 'clients'), { company_name: 'Sneaky', owner_uid: uid, archived: false, total_billed_php: 0 }))
  // Reading their own (missing) profile is allowed, so the app can tell them to ask an administrator.
  await allowed(getDoc(doc(stranger, `users/${uid}`)))
})

test('inactive accounts are locked out', async () => {
  const former = await clientFor('former@eacomm.test')
  await denied(getDoc(doc(former, 'clients/acme')))
})

test('users can update their own last sign-in time but not their role', async () => {
  await allowed(updateDoc(doc(rep, `users/${ids.rep}`), { last_login_at: new Date() }))
  await denied(updateDoc(doc(rep, `users/${ids.rep}`), { role: 'admin' }))
  await denied(getDoc(doc(rep, `users/${ids.otherRep}`)))
  await allowed(getDoc(doc(admin, `users/${ids.rep}`)))
})

/* ---------- Clients and contacts ---------- */

test('any active user can add a client with a list of contacts', async () => {
  await allowed(addDoc(collection(rep, 'clients'), {
    company_name: 'Beta Inc', owner_uid: ids.rep, archived: false, total_billed_php: 0,
    contacts: [{ id: 'c1', name: 'Ana', email: 'ana@beta.test', phone: '', position: 'CFO', is_primary: true }],
  }))
})

test('contacts must be a list of at most 50 entries', async () => {
  const base = { company_name: 'Gamma', owner_uid: ids.rep, archived: false, total_billed_php: 0 }
  await denied(addDoc(collection(rep, 'clients'), { ...base, contacts: 'Ana, Ben' }))
  const many = Array.from({ length: 51 }, (_, i) => ({ id: `c${i}`, name: `Contact ${i}`, is_primary: i === 0 }))
  await denied(addDoc(collection(rep, 'clients'), { ...base, contacts: many }))
  await denied(updateDoc(doc(rep, 'clients/acme'), { contacts: { primary: 'Ana' } }))
})

test('a client cannot be created on behalf of someone else', async () => {
  await denied(addDoc(collection(rep, 'clients'), { company_name: 'Spoof', owner_uid: ids.otherRep, archived: false, total_billed_php: 0 }))
})

test('only admins can archive a client or change its billed total', async () => {
  await denied(updateDoc(doc(rep, 'clients/acme'), { archived: true }))
  await denied(updateDoc(doc(rep, 'clients/acme'), { total_billed_php: 999999 }))
  await allowed(updateDoc(doc(rep, 'clients/acme'), { industry: 'Retail' }))
  await allowed(updateDoc(doc(admin, 'clients/acme'), { archived: true }))
})

/* ---------- Deals ---------- */

test("sales reps only see their own deals; admins see all", async () => {
  await allowed(getDoc(doc(rep, 'deals/rep-deal')))
  await denied(getDoc(doc(rep, 'deals/other-deal')))
  await allowed(getDoc(doc(admin, 'deals/other-deal')))
})

test('sales reps can move their own deals but not reassign or touch others', async () => {
  await allowed(updateDoc(doc(rep, 'deals/rep-deal'), { stage: 'Proposal Sent' }))
  await denied(updateDoc(doc(rep, 'deals/rep-deal'), { assigned_to: ids.otherRep }))
  await denied(updateDoc(doc(rep, 'deals/other-deal'), { stage: 'Qualified' }))
  await denied(updateDoc(doc(rep, 'deals/rep-deal'), { stage: 'Won it' }))
  await allowed(updateDoc(doc(admin, 'deals/rep-deal'), { assigned_to: ids.otherRep }))
})

test('sales reps can only create deals assigned to themselves', async () => {
  await allowed(addDoc(collection(rep, 'deals'), { title: 'Mine', stage: 'Lead', value: 1000, assigned_to: ids.rep }))
  await denied(addDoc(collection(rep, 'deals'), { title: 'Theirs', stage: 'Lead', value: 1000, assigned_to: ids.otherRep }))
  await denied(addDoc(collection(rep, 'deals'), { title: 'Negative', stage: 'Lead', value: -5, assigned_to: ids.rep }))
})

/* ---------- Milestones ---------- */

const milestone = (dealId, overrides = {}) => ({
  deal_id: dealId, name: 'Downpayment', percentage: 30, amount: 60000, due_date: '2026-12-15',
  status: 'Pending', invoice_id: null, assigned_to: ids.rep, ...overrides,
})

test('milestones can only be scheduled on closed-won deals', async () => {
  await allowed(addDoc(collection(rep, 'milestones'), milestone('won-deal')))
  await denied(addDoc(collection(rep, 'milestones'), milestone('rep-deal')))
})

test('a new milestone cannot start as Invoiced or Paid, or exceed 100%', async () => {
  await denied(addDoc(collection(rep, 'milestones'), milestone('won-deal', { status: 'Paid' })))
  await denied(addDoc(collection(rep, 'milestones'), milestone('won-deal', { percentage: 120 })))
})

test('an itemized payment may list up to 50 items, and items cannot change afterwards', async () => {
  const items = count => Array.from({ length: count }, (_, i) => ({ name: `Item ${i + 1}`, amount: 100 }))
  await allowed(addDoc(collection(rep, 'milestones'), milestone('won-deal', { line_items: items(3) })))
  await allowed(addDoc(collection(rep, 'milestones'), milestone('won-deal', { line_items: items(50) })))
  await denied(addDoc(collection(rep, 'milestones'), milestone('won-deal', { line_items: items(51) })))
  await denied(addDoc(collection(rep, 'milestones'), milestone('won-deal', { line_items: 'Laptop' })))
  await seed('milestones/m-items', milestone('won-deal', { line_items: items(2) }))
  await denied(updateDoc(doc(rep, 'milestones/m-items'), { line_items: items(1) }))
})

test('sales reps cannot mark a milestone Paid', async () => {
  await seed('milestones/m1', milestone('won-deal', { status: 'Ready to Invoice' }))
  await allowed(updateDoc(doc(rep, 'milestones/m1'), { status: 'Pending' }))
  await denied(updateDoc(doc(rep, 'milestones/m1'), { status: 'Paid' }))
})

/* ---------- Billing statements ---------- */

const statement = (status, overrides = {}) => ({
  invoice_number: '2026-11-001', amount: 60000, currency: 'PHP', status, deal_id: 'won-deal',
  milestone_ids: ['m1'], milestone_id: 'm1', assigned_to: ids.rep, issued_by_uid: ids.rep, ...overrides,
})

test('a rep can issue a statement for several ready milestones of their won deal', async () => {
  await seed('milestones/m1', milestone('won-deal', { status: 'Ready to Invoice' }))
  await seed('milestones/m2', milestone('won-deal', { status: 'Ready to Invoice', name: 'Midpoint', amount: 80000 }))
  const batch = writeBatch(rep)
  batch.set(doc(rep, 'invoices/s1'), statement('Issued', { milestone_ids: ['m1', 'm2'], amount: 140000 }))
  batch.update(doc(rep, 'milestones/m1'), { status: 'Invoiced', invoice_id: 's1', invoice_number: '2026-11-001' })
  batch.update(doc(rep, 'milestones/m2'), { status: 'Invoiced', invoice_id: 's1', invoice_number: '2026-11-001' })
  await allowed(batch.commit())
})

test('a statement records VAT as inclusive or exclusive, with a VAT amount', async () => {
  await seed('milestones/m1', milestone('won-deal', { status: 'Ready to Invoice' }))
  const issue = (id, vat) => {
    const batch = writeBatch(rep)
    batch.set(doc(rep, `invoices/${id}`), statement('Issued', vat))
    batch.update(doc(rep, 'milestones/m1'), { status: 'Invoiced', invoice_id: id, invoice_number: '2026-11-001' })
    return batch.commit()
  }
  await denied(issue('v1', { vat_mode: 'zero-rated', vat_amount: 0 }))
  await denied(issue('v2', { vat_mode: 'exclusive', vat_amount: '7200' }))
  await allowed(issue('v3', { vat_mode: 'exclusive', vat_rate: 0.12, vat_net: 60000, vat_amount: 7200, amount: 67200 }))
})

test('a statement cannot be issued for an open deal, as Paid, or without linking its milestone', async () => {
  await seed('deals/open-deal', { title: 'Open', client_id: 'acme', stage: 'Qualified', value: 1000, assigned_to: ids.rep })
  await seed('milestones/m1', milestone('won-deal', { status: 'Ready to Invoice' }))
  await denied(setDoc(doc(rep, 'invoices/s1'), statement('Issued')))
  const paid = writeBatch(rep)
  paid.set(doc(rep, 'invoices/s2'), statement('Paid'))
  paid.update(doc(rep, 'milestones/m1'), { status: 'Invoiced', invoice_id: 's2', invoice_number: '2026-11-001' })
  await denied(paid.commit())
  const wrongDeal = writeBatch(rep)
  wrongDeal.set(doc(rep, 'invoices/s3'), statement('Issued', { deal_id: 'open-deal' }))
  wrongDeal.update(doc(rep, 'milestones/m1'), { status: 'Invoiced', invoice_id: 's3', invoice_number: '2026-11-001' })
  await denied(wrongDeal.commit())
})

test('a milestone cannot join a statement that does not list it', async () => {
  await seed('milestones/m1', milestone('won-deal', { status: 'Ready to Invoice' }))
  await seed('milestones/m9', milestone('won-deal', { status: 'Ready to Invoice' }))
  const batch = writeBatch(rep)
  batch.set(doc(rep, 'invoices/s1'), statement('Issued'))
  batch.update(doc(rep, 'milestones/m1'), { status: 'Invoiced', invoice_id: 's1', invoice_number: '2026-11-001' })
  batch.update(doc(rep, 'milestones/m9'), { status: 'Invoiced', invoice_id: 's1', invoice_number: '2026-11-001' })
  await denied(batch.commit())
})

test('issued statements cannot be edited, only paid or cancelled', async () => {
  await seed('invoices/s1', statement('Issued'))
  await denied(updateDoc(doc(rep, 'invoices/s1'), { amount: 1 }))
  await denied(updateDoc(doc(admin, 'invoices/s1'), { amount: 1 }))
  await denied(updateDoc(doc(admin, 'invoices/s1'), { status: 'Paid', amount: 1 }))
})

test('only admins can mark a statement Paid', async () => {
  await seed('invoices/s1', statement('Issued'))
  await denied(updateDoc(doc(rep, 'invoices/s1'), { status: 'Paid' }))
  await allowed(updateDoc(doc(admin, 'invoices/s1'), { status: 'Paid', payment_reference: 'OR-1182', amount_php: 60000, php_rate: 1 }))
})

test('the owner can cancel their statement, and its milestones become billable again', async () => {
  await seed('invoices/s1', statement('Issued'))
  await seed('milestones/m1', milestone('won-deal', { status: 'Invoiced', invoice_id: 's1', invoice_number: '2026-11-001' }))
  await denied(updateDoc(doc(otherRep, 'invoices/s1'), { status: 'Cancelled' }))
  const batch = writeBatch(rep)
  batch.update(doc(rep, 'invoices/s1'), { status: 'Cancelled', cancelled_by_uid: ids.rep })
  batch.update(doc(rep, 'milestones/m1'), { status: 'Ready to Invoice', invoice_id: null, invoice_number: null })
  await allowed(batch.commit())
})

test('a milestone cannot leave a statement that is still issued', async () => {
  await seed('invoices/s1', statement('Issued'))
  await seed('milestones/m1', milestone('won-deal', { status: 'Invoiced', invoice_id: 's1', invoice_number: '2026-11-001' }))
  await denied(updateDoc(doc(rep, 'milestones/m1'), { status: 'Ready to Invoice', invoice_id: null, invoice_number: null }))
})

test('paid and cancelled statements are final, even for admins', async () => {
  await seed('invoices/paid', statement('Paid'))
  await seed('invoices/cancelled', statement('Cancelled'))
  await denied(updateDoc(doc(admin, 'invoices/paid'), { status: 'Cancelled' }))
  await denied(updateDoc(doc(admin, 'invoices/cancelled'), { status: 'Paid' }))
})

/* ---------- Archiving (hide, never delete) ---------- */

test('only admins can archive or restore a deal', async () => {
  await denied(updateDoc(doc(rep, 'deals/rep-deal'), { archived: true }))
  await allowed(updateDoc(doc(admin, 'deals/rep-deal'), { archived: true }))
  await denied(updateDoc(doc(rep, 'deals/rep-deal'), { archived: false }))
  await allowed(updateDoc(doc(admin, 'deals/rep-deal'), { archived: false }))
  await denied(deleteDoc(doc(rep, 'deals/rep-deal')))
})

test('only admins can archive a milestone', async () => {
  await seed('milestones/m1', milestone('won-deal'))
  await denied(updateDoc(doc(rep, 'milestones/m1'), { archived: true }))
  await allowed(updateDoc(doc(admin, 'milestones/m1'), { archived: true }))
})

test('admins can archive and restore paid or cancelled statements, never open ones', async () => {
  await seed('invoices/paid', statement('Paid'))
  await seed('invoices/cancelled', statement('Cancelled'))
  await seed('invoices/open', statement('Issued'))
  await denied(updateDoc(doc(rep, 'invoices/paid'), { archived: true }))
  await allowed(updateDoc(doc(admin, 'invoices/paid'), { archived: true }))
  await allowed(updateDoc(doc(admin, 'invoices/paid'), { archived: false }))
  await allowed(updateDoc(doc(admin, 'invoices/cancelled'), { archived: true }))
  await denied(updateDoc(doc(admin, 'invoices/open'), { archived: true }))
  await denied(updateDoc(doc(admin, 'invoices/paid'), { archived: true, amount: 1 }))
  await denied(deleteDoc(doc(admin, 'invoices/paid')))
})

test('older Sent statements can still be paid or cancelled', async () => {
  await seed('invoices/old', statement('Sent', { milestone_ids: null }))
  await allowed(updateDoc(doc(admin, 'invoices/old'), { status: 'Cancelled' }))
})

test("sales reps cannot see another rep's statements", async () => {
  await seed('invoices/theirs', statement('Issued', { assigned_to: ids.otherRep }))
  await denied(getDoc(doc(rep, 'invoices/theirs')))
  await allowed(getDoc(doc(otherRep, 'invoices/theirs')))
})

test('deal currency must be PHP or USD', async () => {
  await allowed(addDoc(collection(rep, 'deals'), { title: 'Export', stage: 'Lead', value: 5000, currency: 'USD', assigned_to: ids.rep }))
  await denied(addDoc(collection(rep, 'deals'), { title: 'Euro', stage: 'Lead', value: 5000, currency: 'EUR', assigned_to: ids.rep }))
})

/* ---------- Deal notes and activity ---------- */

test('reps can add notes to their own deals only, in their own name', async () => {
  await allowed(addDoc(collection(rep, 'deals/rep-deal/activity'), { type: 'note', text: 'Called the client', author_uid: ids.rep }))
  await denied(addDoc(collection(rep, 'deals/rep-deal/activity'), { type: 'note', text: 'Spoofed', author_uid: ids.otherRep }))
  await denied(addDoc(collection(rep, 'deals/other-deal/activity'), { type: 'note', text: 'Not mine', author_uid: ids.rep }))
  await denied(getDocs(collection(rep, 'deals/other-deal/activity')))
  await allowed(getDocs(collection(admin, 'deals/other-deal/activity')))
})

test('notes cannot be edited or deleted', async () => {
  await seed('deals/rep-deal/activity/n1', { type: 'note', text: 'First call', author_uid: ids.rep })
  await denied(updateDoc(doc(rep, 'deals/rep-deal/activity/n1'), { text: 'Changed' }))
  await denied(deleteDoc(doc(rep, 'deals/rep-deal/activity/n1')))
})

/* ---------- Adding users ---------- */

test('only admins can add people to the team', async () => {
  await denied(setDoc(doc(rep, 'invites/new@eacomm.test'), { email: 'new@eacomm.test', full_name: 'New Person', role: 'admin' }))
  await allowed(setDoc(doc(admin, 'invites/new@eacomm.test'), { email: 'new@eacomm.test', full_name: 'New Person', role: 'sales_rep' }))
  await denied(setDoc(doc(admin, 'invites/bad@eacomm.test'), { email: 'bad@eacomm.test', full_name: 'Bad', role: 'owner' }))
  await denied(getDocs(collection(rep, 'invites')))
})

test('an invited person creates their own profile with the invited role, and nobody else can', async () => {
  await seed('invites/new@eacomm.test', { email: 'new@eacomm.test', full_name: 'New Person', role: 'sales_rep' })
  const uid = await createAccount('new@eacomm.test', { verified: true })
  const person = await clientFor('new@eacomm.test')
  await denied(setDoc(doc(person, `users/${uid}`), { full_name: 'New Person', email: 'new@eacomm.test', role: 'admin', is_active: true }))
  const batch = writeBatch(person)
  batch.set(doc(person, `users/${uid}`), { full_name: 'New Person', email: 'new@eacomm.test', role: 'sales_rep', is_active: true })
  batch.delete(doc(person, 'invites/new@eacomm.test'))
  await allowed(batch.commit())

  const strangerUid = await createAccount('stranger@eacomm.test', { verified: true })
  const stranger = await clientFor('stranger@eacomm.test')
  await denied(setDoc(doc(stranger, `users/${strangerUid}`), { full_name: 'Stranger', email: 'stranger@eacomm.test', role: 'sales_rep', is_active: true }))
})

test('only admins can remove a person, who then loses access but their deals stay', async () => {
  await denied(deleteDoc(doc(rep, `users/${ids.otherRep}`)))
  await denied(deleteDoc(doc(rep, `users/${ids.rep}`)))
  await allowed(deleteDoc(doc(admin, `users/${ids.otherRep}`)))
  await denied(getDoc(doc(otherRep, 'deals/other-deal')))
  assert.equal((await getDoc(doc(admin, 'deals/other-deal'))).data().title, 'Other rep deal')
})

/* ---------- Invoice number counter ---------- */

test('the invoice counter can only go up by exactly one', async () => {
  await allowed(setDoc(doc(rep, 'counters/invoices_2026'), { prefix: '2026-11-', last_sequence: 1 }))
  await denied(setDoc(doc(rep, 'counters/invoices_2026'), { prefix: '2026-11-', last_sequence: 5 }))
  await allowed(setDoc(doc(rep, 'counters/invoices_2026'), { prefix: '2026-11-', last_sequence: 2 }))
  await denied(setDoc(doc(rep, 'counters/invoices_2026'), { prefix: '2026-11-', last_sequence: 1 }))
})

/* ---------- Everything else ---------- */

test('collections outside the CRM are closed', async () => {
  await denied(getDocs(collection(admin, 'secrets')))
  await denied(setDoc(doc(admin, 'secrets/x'), { value: 1 }))
})
