# EACOMM CRM: developer guide

Everything needed to run, test, and deploy the app. For what the app does and how to use it, see the [README](../README.md).

**Stack:** React 19 and Vite 8, Firebase Authentication and Cloud Firestore, Tailwind CSS 4, `@dnd-kit/core` (pipeline board), `jspdf` (PDF downloads), `three` (the 3D Workspace ID badge), `lucide-react` (icons), and `oxlint` (linting).

## Local development

Use Node.js 24 and npm. From the project root in Windows PowerShell, run these commands and open the local URL printed by Vite.

```powershell
npm.cmd ci
npm.cmd run dev
```

Use `npm.cmd run lint` to check the code, `npm.cmd run build` to build into `dist/`, and `npm.cmd run preview` to preview the build locally.

`npm.cmd run dev` talks to the live Firebase project set in `src/firebase/config.js` (`crm-eacomm`, also the default in `.firebaserc`).

## Local emulators and security rules tests

To work without touching live data, run the app against the Firebase Local Emulator Suite. It needs Java 11 or newer and the Firebase CLI (`npm.cmd install -g firebase-tools`). Everything uses the `demo-crm` project ID; Firebase never connects `demo-` projects to a real database. Ports are Auth 9099 and Firestore 8085 (8080 is often taken by other servers), set in `firebase.json`.

1. `npm.cmd run emulators` starts the Auth and Firestore emulators. Leave it running; the Emulator UI link it prints shows the data.
2. In a second terminal, `npm.cmd run seed:local` adds sample clients and deals plus two test accounts: `admin@eacomm.test` (administrator) and `rep@eacomm.test` (sales representative), both with the password `test-password-123`. Emulator data is cleared when the emulators stop, so seed again after each start.
3. `npm.cmd run dev:local` starts the app in emulator mode. Sign in with one of the test accounts.

`npm.cmd run test:rules` starts the emulators, runs the security rules tests in `tests/firestore.rules.test.mjs`, and the end-to-end billing test in `tests/lifecycle.test.mjs`, and shuts them down. The rules tests sign in as an administrator, two sales representatives, an inactive account, an invited person, and a signed-out visitor, and check who can read and change clients, contacts, deals and their notes, milestones, billing statements, invites, and the statement counter. The lifecycle test runs the app's own service code through client → USD deal → milestone payments → billing statement → cancel → reissue → paid. They use Node's built-in test runner and the app's own Firebase library, so there is nothing extra to install. Run them before publishing `firestore.rules`.

`npm.cmd run test:e2e` runs the browser tests in `tests/e2e/` with Playwright. It starts the emulators, starts the app in emulator mode on port 5175, and drives it in the installed Google Chrome (no browser download). `billing-flow.spec.mjs` signs in as the administrator and goes through the screens: add a client, open a deal from the client's panel, mark it Closed Won, save a 30 / 40 / 30 schedule, mark the first payment ready, issue the billing statement, and mark it paid. `sales-rep.spec.mjs` checks that a sales representative sees only their own deals, no Team page, and no Mark as Paid button, while an administrator sees every deal. When a test fails, its screenshot and trace are saved in `test-results/`; open a trace with `npx playwright show-trace <file>`.

`npm.cmd run test:reads` is the Firestore read benchmark (`tests/read-budget.test.mjs`). It seeds about a year of records (120 clients, 240 deals, 465 payments, 300 billing statements, 2 administrators and 5 sales representatives), opens the app's own live listeners, and prints the reads one sign-in costs for each role. It then projects a busy day (everyone opens the app 4 times, 150 changes reach 7 open sessions) and fails if that passes half of the free plan's 50,000 reads a day. It also checks that the two composite indexes the sales representatives' deal queries need are in `firestore.indexes.json`. The last run: 953 reads per administrator sign-in, 286 per sales representative, about 14,400 reads on a busy day (29% of the free limit).

## Automatic checks and deploys

GitHub Actions runs `.github/workflows/ci.yml`:

- **Every pull request to `main`** (and every push to `main`): installs dependencies, runs lint, builds the app, and runs the security rules tests, the read benchmark, and the browser tests on the emulators. The result shows as a check on the pull request.
- **Every push to `main`**, only after those checks pass: deploys the website, `firestore.rules`, and `firestore.indexes.json` to the `crm-eacomm` project. Merging a pull request counts as a push.

The deploy step needs a service account key, added once as a repository secret:

1. In the Firebase console, open the `crm-eacomm` project, then **Project settings → Service accounts → Generate new private key**. A JSON file downloads.
2. On GitHub, open the repository's **Settings → Secrets and variables → Actions → New repository secret**. Name it `FIREBASE_SERVICE_ACCOUNT` and paste the whole contents of the JSON file.
3. Delete the downloaded file afterwards. Never commit it: it grants admin access to the Firebase project.

Without the secret, pull request checks still run; only the deploy fails, with a message pointing here. You can also run the workflow by hand from the repository's **Actions** tab (**CI → Run workflow**).

## Firebase setup and access

1. Configure the Firebase web app in `src/firebase/config.js` and create a Cloud Firestore database.
2. In **Firebase console → Authentication → Sign-in method**, turn on:
   - **Email/Password**.
   - **Google**, choosing a support email.
3. In **Authentication → Settings → Authorized domains**, make sure every address the app is opened from is listed (`crm-eacomm.web.app` and `crm-eacomm.firebaseapp.com` are there by default; add preview-channel or custom domains). Google sign-in only works on listed domains.
4. The first administrator is created by hand: an account in Firebase Authentication plus a Firestore `users/{AUTH_UID}` document with `full_name`, `email`, `role: "admin"`, and `is_active: true`. After that, administrators add everyone else on the **Team** page.
5. Apply `firestore.rules` and `firestore.indexes.json` before working with real data (`firebase deploy --only firestore`, or merge to `main` and let CI deploy them).
6. To host the app, run `npm.cmd run build` and deploy `dist/` with Firebase Hosting. `firebase.json` already rewrites every path to `index.html`.

The Firestore collections are `users`, `invites`, `clients`, `deals` (with an `activity` subcollection per deal), `milestones`, `invoices` (billing statements), and `counters`. Any other path is denied by the rules.

## Statement numbering and existing records

- Statement numbers use `YYYY-MM-NNN` and the Manila calendar. The sequence in `counters/invoices_YYYY` continues across months within the same year, and the rules only let it increase by exactly one.
- Older records keep working: `Draft`/`Sent` statements show as Issued (and can be paid or cancelled), `Void` shows as Cancelled, deals and milestones without a currency are PHP, and older single-milestone statements print their one milestone.
- Before rolling out the rules to an existing project, backfill `assigned_to` on older milestones and statements from their deal. Closed deals also need `closed_at` to appear on the board (it shows active deals plus deals closed in the last 60 days).
- Verify role permissions, numbering, and billing transitions with non-production data before rollout.

## Project layout

- `src/App.jsx` handles authentication and the profile check, then renders either `LoginPage` or `Dashboard`.
- `src/components/Dashboard.jsx` holds the workspace pages, forms, and exports; its data comes from `src/services/`. Overview, analytics, account settings, and the Workspace ID have their own components alongside it.
- The top bar has three buttons: `HelpMenu.jsx`, `CalendarButton.jsx` (its events come from `calendarEvents.js`) and `NotificationBell.jsx` (its items come from `attention.js`). The calendar and the bell work from the records already on screen and store nothing in Firestore.
- The Help menu links to `/help/EACOMM-CRM-User-Manual.pdf` and `/help/EACOMM-CRM-Admin-Manual.pdf`. A small plugin in `vite.config.js` serves them from `docs/deliverables/` during development and copies them into the build, so replacing those two PDFs updates the Help menu on the next deploy.
- `src/services/` holds every Firestore read and write: `workspace.js` (live listeners, scoped by role), `clients.js`, `deals.js`, `milestones.js`, `billing.js` (billing statement transactions: issue, mark paid, cancel), and `team.js` (invites and accounts). Components call these instead of Firestore directly.
- `src/types.js` documents every record (users, invites, clients, contacts, deals, activity, milestones, billing statements, counters) as JSDoc types. The project is JavaScript, so these stand in for TypeScript interfaces; VS Code uses them for autocomplete.
- `src/lib/` has formatting and Manila date helpers, payment schedule rules (`milestoneSchedule.js`: percentage milestones, recurring and itemized payments, and the contract value worked out from payment amounts), report definitions (`reports.js`) and the Excel builder (`xlsx.js`), the PDF builders (`invoicePdf.js`, including the billing statement template), currency (`currency.js`), addresses (`address.js`), billing statement statuses and wording (`statements.js`), and profile photo processing.
- `firestore.rules` is the source of truth for who can read and write each collection.
- `CHANGES.md` lists earlier fixes. `tests/` holds the security rules tests and the local seed script.
- `WelcomePage.jsx` and `CrmWelcomeSection.jsx` are an alternate welcome layout that the app does not currently use. The live sign-in screen is `LoginPage.jsx`.

## Payment schedules and the contract value

- **Milestones** (fixed scope) split the deal value by percentage and must reach exactly 100%.
- **Recurring** payments take a fixed amount per period. The deal's value (total contract value) is worked out from the payments: amounts already scheduled plus the new payments. It is saved in the same batch as the new milestones (`createSchedule` in `src/services/milestones.js`).
- **Itemized** payments set the contract value the same way, unless **Fixed scope** is chosen; then the items must add up to what is left on the deal.
- A milestone's share is always worked out as its amount over the deal's current value (`shareOf` in `src/lib/milestoneSchedule.js`), never read from the saved `percentage`. Shares therefore stay right after an upgrade or a renewal changes the value. A billing statement records each milestone's share at the moment it is issued.
