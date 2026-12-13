// Browser tests (Playwright) for the main flows, run against the local emulators.
// `npm run test:e2e` starts the Auth and Firestore emulators, then this config starts the app
// in emulator mode on port 5175 and drives it in Chrome. Tests share one database, so they run
// one at a time, in file order.
import { defineConfig } from '@playwright/test'

const PORT = 5175

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.mjs',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // The Chrome already installed (on GitHub's runners too), so no browser download is needed.
    channel: 'chrome',
    viewport: { width: 1366, height: 860 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npx vite --mode emulator --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
