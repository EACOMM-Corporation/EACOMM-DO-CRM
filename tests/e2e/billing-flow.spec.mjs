// The main path through the CRM, as an administrator: add a client, open a deal, win it,
// schedule its payments, bill one on a billing statement, and record the payment.
import { test, expect } from '@playwright/test'
import { signIn, openPage, dateFromToday } from './helpers.mjs'

const CLIENT = 'Playwright Trading Corp.'
const DEAL = 'Warehouse Tracking System'

test('client to paid billing statement', async ({ page }) => {
  await signIn(page, 'admin@eacomm.test')
  const modal = page.locator('.modal')

  // 1. Add a client. (An empty list shows a second "Add client" button in its message.)
  await openPage(page, 'Clients & Contacts')
  await page.getByRole('button', { name: 'Add client' }).first().click()
  await modal.getByLabel('Company name').fill(CLIENT)
  await modal.getByLabel('Industry').fill('Logistics')
  await modal.getByRole('button', { name: 'Save client' }).click()
  await expect(modal).toBeHidden()

  // 2. Open a deal for it from the client's side panel.
  await page.getByText(CLIENT).first().click()
  await page.getByRole('dialog', { name: CLIENT }).getByRole('button', { name: 'New deal' }).click()
  await modal.getByLabel('Deal title').fill(DEAL)
  await expect(modal.getByLabel('Client')).not.toHaveValue('')
  await modal.getByLabel('Value').fill('300000')
  await modal.getByRole('button', { name: 'Save deal' }).click()
  await expect(modal).toBeHidden()

  // 3. Win it, from its card on the pipeline.
  await openPage(page, 'Sales Pipeline')
  await page.getByText(DEAL).first().click()
  const drawer = page.getByRole('dialog', { name: DEAL })
  await drawer.getByRole('button', { name: 'Mark Closed Won' }).click()

  // 4. Schedule the payments with the 30 / 40 / 30 split (the default).
  await drawer.getByRole('button', { name: 'Create milestone payments' }).click()
  for (let i = 1; i <= 3; i++) {
    await modal.getByLabel(`Milestone ${i} target date (tentative)`).fill(dateFromToday(i * 30))
  }
  await modal.getByRole('button', { name: /^Save 3 milestones/ }).click()
  await expect(modal).toBeHidden()

  // 5. The first payment is due: mark it ready, then bill it.
  if (!(await drawer.isVisible())) await page.getByText(DEAL).first().click()
  await drawer.getByRole('button', { name: 'Mark ready to bill' }).click()
  await drawer.getByRole('button', { name: 'Create billing statement' }).click()
  await expect(modal.getByText('₱90,000.00').first()).toBeVisible()
  await modal.getByRole('button', { name: 'Issue billing statement' }).click()
  await expect(modal).toBeHidden()
  if (await drawer.isVisible()) await drawer.getByRole('button', { name: 'Close' }).first().click()

  // 6. The client pays: record it on Billing Statements.
  // Statements are grouped by client: open the client's group, then find the deal's statement.
  await openPage(page, 'Billing Statements')
  const clientGroup = page.getByRole('button', { name: new RegExp(CLIENT) })
  if ((await clientGroup.getAttribute('aria-expanded')) !== 'true') await clientGroup.click()
  const statement = page.getByRole('row', { name: new RegExp(DEAL) })
  await expect(statement).toContainText('Issued')
  await statement.getByRole('button', { name: 'Mark as Paid' }).click()
  await modal.getByLabel('Payment reference (optional)').fill('OR-2026-0001')
  await modal.getByRole('button', { name: 'Mark as Paid' }).click()
  await expect(modal).toBeHidden()
  await expect(statement).toContainText('Paid')
})
