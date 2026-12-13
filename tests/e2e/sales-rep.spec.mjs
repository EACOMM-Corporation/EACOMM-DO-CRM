// What a sales representative sees: only their own deals, no Team page, and no way to mark a
// billing statement paid. (The security rules enforce the same limits; see firestore.rules.)
import { test, expect } from '@playwright/test'
import { signIn, openPage } from './helpers.mjs'

test('a sales rep sees only their own deals and no admin tools', async ({ page }) => {
  await signIn(page, 'rep@eacomm.test')
  const nav = page.getByRole('navigation')

  await expect(nav.getByRole('button', { name: 'Overview', exact: true })).toBeVisible()
  await expect(nav.getByRole('button', { name: 'Team', exact: true })).toHaveCount(0)

  await openPage(page, 'Sales Pipeline')
  await expect(page.getByText('Rep Own Deal').first()).toBeVisible()
  await expect(page.getByText('Admin Only Deal')).toHaveCount(0)

  await openPage(page, 'Billing Statements')
  await expect(page.getByRole('button', { name: 'Mark as Paid' })).toHaveCount(0)
})

test('an administrator sees every deal', async ({ page }) => {
  await signIn(page, 'admin@eacomm.test')
  await openPage(page, 'Sales Pipeline')
  await expect(page.getByText('Rep Own Deal').first()).toBeVisible()
  await expect(page.getByText('Admin Only Deal').first()).toBeVisible()
})
