// Shared steps for the browser tests.
import { expect } from '@playwright/test'
import { PASSWORD } from '../emulator.mjs'

/** Signs in through the sign-in page and waits for the Overview. */
export async function signIn(page, email) {
  await page.goto('/')
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Welcome back,/ })).toBeVisible()
}

/** Opens a page from the sidebar. */
export async function openPage(page, name) {
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
}

/** A date this many days from today, as YYYY-MM-DD (the format date fields take). */
export function dateFromToday(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}
