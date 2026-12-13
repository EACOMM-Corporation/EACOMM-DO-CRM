// Runs once before the browser tests: empties the emulators, creates the two test accounts, and
// adds one open deal for each of them (used by the sales-rep test). The billing-flow test adds
// its own records through the app itself.
import { resetEmulators, createUser, seed } from '../emulator.mjs'

export default async function globalSetup() {
  await resetEmulators()
  const admin = await createUser('admin@eacomm.test', { role: 'admin', name: 'Admin' })
  const rep = await createUser('rep@eacomm.test', { name: 'Test Rep' })
  await seed('clients/seed-client', { company_name: 'Seeded Client Inc.', industry: 'Software', owner_uid: admin, archived: false, total_billed_php: 0, contacts: [] })
  const deal = { client_id: 'seed-client', client_name: 'Seeded Client Inc.', value: 50000, currency: 'PHP', stage: 'Qualified', probability: 40, expected_close: '2027-03-31', archived: false }
  await seed('deals/admin-deal', { ...deal, title: 'Admin Only Deal', assigned_to: admin, assignee_name: 'Admin' })
  await seed('deals/rep-deal', { ...deal, title: 'Rep Own Deal', assigned_to: rep, assignee_name: 'Test Rep' })
}
