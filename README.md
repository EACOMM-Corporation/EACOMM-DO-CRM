<p align="center">
  <img src="docs/hero.svg" alt="EACOMM CRM. From first contact to final payment. Every client, deal, payment schedule and billing statement in one live workspace for the whole team." width="100%">
</p>

<p align="center">
  <a href="https://crm-eacomm.web.app"><img src="docs/buttons/open-app.svg" alt="Open the app" height="44"></a>
  <a href="#how-to-use-eacomm-crm"><img src="docs/buttons/how-to.svg" alt="How to use it" height="44"></a>
  <a href="#who-can-do-what"><img src="docs/buttons/roles.svg" alt="Roles" height="44"></a>
  <a href="docs/DEVELOPMENT.md"><img src="docs/buttons/developers.svg" alt="Developer guide" height="44"></a>
</p>

<p align="center">
  <a href="https://github.com/nicolMel/CRM-DO-CRM.-Dynamic-Online-CRM-/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/nicolMel/CRM-DO-CRM.-Dynamic-Online-CRM-/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="React 19" src="https://img.shields.io/badge/React-19-2f6529?logo=react&logoColor=white">
  <img alt="Vite 8" src="https://img.shields.io/badge/Vite-8-2f6529?logo=vite&logoColor=white">
  <img alt="Firebase" src="https://img.shields.io/badge/Firebase-Auth%20%2B%20Firestore-2f6529?logo=firebase&logoColor=white">
  <img alt="Currencies" src="https://img.shields.io/badge/currencies-PHP%20%C2%B7%20USD-2f6529">
</p>

<br>

**EACOMM CRM** is the one place where EACOMM keeps track of a sale from the first hello to the last peso. Clients and their contacts, the deals you're chasing, how a won deal gets paid (in milestones, every month, or itemized), the billing statements you send, and the money that comes back are all in one workspace that updates live for the whole team.

## The journey of a deal

Every record in the app is a step on one path. Learn the path and you know the app.

<p align="center">
  <img src="docs/journey.svg" alt="The journey of a deal: Client, Deal, Won, Scheduled, Billed, Paid" width="100%">
</p>

A deal that doesn't go through ends as **Closed Lost**. A billing statement that was wrong can be cancelled; its payments go back to **Ready to bill** so a corrected one can be issued.

## What's inside

<table>
  <tr>
    <td width="56" align="center"><img src="docs/icons/layout-dashboard.svg" width="36" alt=""></td>
    <td><b>Overview</b><br>Your day at a glance: what <b>needs attention</b> (delayed statements, milestones to bill, deals near their close date), upcoming deals, and totals in PHP.</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/icons/building.svg" width="36" alt=""></td>
    <td><b>Clients &amp; Contacts</b><br>Every company, its TIN and address, and all its people. Open a company for its full record: contract value, collected, outstanding, deals, and statements.</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/icons/kanban.svg" width="36" alt=""></td>
    <td><b>Sales Pipeline</b><br>Drag deals from <b>Lead</b> to <b>Closed Won</b> on a board, or work in a spreadsheet-style <b>Sheet</b>. Each deal has its own panel with the next step and a notes log.</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/icons/calendar-clock.svg" width="36" alt=""></td>
    <td><b>Milestones</b><br>How each won deal gets paid: percentage milestones, <b>recurring</b> payments, or an <b>itemized</b> one-time payment. Mark each one <b>Ready to bill</b>.</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/icons/receipt.svg" width="36" alt=""></td>
    <td><b>Billing Statements</b><br>Issue statements on the company letterhead, download the PDF, mark them paid, or cancel and reissue.</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/icons/chart-line.svg" width="36" alt=""></td>
    <td><b>Reports</b><br>Revenue, win rate, pipeline, forecast, top clients, and team performance. Export to Excel, CSV, or PDF.</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/icons/users.svg" width="36" alt=""></td>
    <td><b>Team</b><br>Administrators invite people and choose who sees what.</td>
  </tr>
</table>

Also on every page:

- <img src="docs/icons/bell.svg" width="20" align="absmiddle" alt=""> &nbsp;the **bell**, which lists what needs attention;
- a **calendar**, which shows close dates, payment target dates and billing statement due dates by month;
- a **Help** button (**?**), which opens the User Manual (and the Admin Manual for administrators) and a few quick tips;
- <img src="docs/icons/archive.svg" width="20" align="absmiddle" alt=""> &nbsp;an **Archived** button, which keeps old records out of the way without ever deleting them.

<br>

## How to use EACOMM CRM

> [!TIP]
> **New here?** Read steps 1 and 2, then follow a deal through steps 3 to 7. That's the whole app.

### <img src="docs/icons/log-in.svg" width="30" align="absmiddle" alt=""> &nbsp;1. Sign in

<img src="docs/screenshots/login.jpg" alt="The sign-in page" width="100%">

1. Open **[crm-eacomm.web.app](https://crm-eacomm.web.app)**.
2. Choose **Sign in with Google** and use the Gmail address your administrator added. You can also sign in with an email and password.
3. Forgot your password? Press **Forgot password?** and follow the email.

> [!IMPORTANT]
> Only people added on the **Team** page get in. Anyone else sees no data at all. Turn on **2-Step Verification** in your Google account for extra safety.

### <img src="docs/icons/compass.svg" width="30" align="absmiddle" alt=""> &nbsp;2. Find your way around

- The **sidebar** on the left opens each page. On a phone, tap the **menu** button to open it.
- **Clients & Contacts** and **Milestones** each have a search box above their list.
- The **bell** shows what needs attention. Tap an item to jump to it, or press **Mark all as read**.
- The **calendar** button (beside the bell) shows a month view. Days with something scheduled have a coloured dot: green for a statement due, amber for a payment target date, blue for a deal's expected close. Tap a day to see its list, then an item to open its deal.
- The **?** button opens the manuals as PDFs and shows a few quick tips.
- Your **name** (top right) opens **Account settings**: change your password, add a profile photo, or sign out.

### <img src="docs/icons/building.svg" width="30" align="absmiddle" alt=""> &nbsp;3. Add a client

1. Go to **Clients & Contacts** and press **Add client**.
2. Enter the company name, industry, TIN, and the four-line address (Street, Town/Barangay, City/State, Country). The address prints in that order on billing statements.
3. Add one or more **contacts** and press **Make primary** on the main one. Their name and address go on every billing statement.

Tap a company in the list to open its **client record** on the side:

<img src="docs/screenshots/client-panel.jpg" alt="A client record: TIN, address, contract value, collected, outstanding, contacts and deals" width="100%">

From there you can copy an email or phone number in one tap, add a contact, start a **New deal** for this client, or **Edit details**.

> [!TIP]
> Use the **Industry** filter and the search box to narrow a long list. **Archived** shows clients you've archived; open one to restore it.

### <img src="docs/icons/kanban.svg" width="30" align="absmiddle" alt=""> &nbsp;4. Create a deal and move it through the pipeline

1. Go to **Sales Pipeline** and press **Add deal**.
2. Enter the deal title, pick the client, and set the value (**PHP** or **USD**), stage, probability, and expected close date. Administrators can also choose who the deal is **assigned to**.
3. **Drag the card** to the next column as the deal moves on. On a phone, use the **Move to…** menu on the card.

<img src="docs/screenshots/pipeline.jpg" alt="The Sales Pipeline board with five stages" width="100%">

Tap any deal to open its panel. It shows the deal's details, how far its billing has come (**Won, Scheduled, Billed, Paid**), the **next step** with a button that does it, every payment, and a **Notes & activity** log of who changed what and when.

<img src="docs/screenshots/deal-panel.jpg" alt="A deal's panel with progress steps, the next step, and its milestone payments" width="100%">

> [!NOTE]
> USD deals show their peso value underneath, at the day's exchange rate. Every total in the app is in PHP. A deal needs a value above zero before it can be marked **Closed Won**.

### <img src="docs/icons/calendar-clock.svg" width="30" align="absmiddle" alt=""> &nbsp;5. Won the deal? Set up how it gets paid

Go to **Milestones** and press **Create milestone payments** (or use the button in the deal's panel). Pick the deal, then choose how the client pays:

| Scheme | Use it when… | How the contract value works |
|---|---|---|
| **Milestones** | The scope is fixed and payment is split in parts, such as **30 / 40 / 30**. | The deal value stays as it is. The parts must add up to exactly **100%**. |
| **Recurring** | The client pays a **fixed amount every month, quarter, or half-year** (support, hosting, retainers). | You enter the **amount per payment**; the contract value is **worked out from the payments**. |
| **Itemized one-time** | One payment made of listed items (a laptop, a license, installation). | By default the contract value **follows the items**. Choose **Fixed scope** if the items must add up to what's left on the deal. |

<img src="docs/screenshots/recurring.jpg" alt="Setting up six monthly payments of 25,000 pesos; the contract value becomes 150,000 pesos" width="100%">

**Recurring payments, step by step**

1. Choose **Recurring**, then set **Every** (monthly, quarterly, or semiannual), the **Amount per payment**, the **Start date**, and the **End date**.
2. The app makes one payment per period, each due at the start of its period, and shows the new contract value. For example, 6 × ₱25,000 = ₱150,000.
3. Need one month to be different (an upgrade, a discount, a paused month)? Change that row's amount before saving.
4. Press **Save**. The deal's contract value updates to match.

> [!TIP]
> **Renewing a contract?** A fully scheduled deal can still take more **Recurring** or **Itemized** payments. The contract value grows and every payment's share is worked out again. Nothing is split evenly behind your back.

Each payment starts as **Pending**. When the work is done or the date comes, switch it to **Ready to bill** in the Milestones table.

<img src="docs/screenshots/milestones.jpg" alt="The Milestones page: status cards, search, status filter, and payments grouped by company and deal" width="100%">

Use the **Status** filter and the search box to find payments. Payments are grouped by company, then by deal, with a progress bar for each deal.

### <img src="docs/icons/receipt.svg" width="30" align="absmiddle" alt=""> &nbsp;6. Bill it

1. Go to **Billing Statements** and press **Create billing statement**, or use the deal panel's **next step**.
2. Pick the deal and tick one or more payments that are **Ready to bill**. One statement can bill several of them.
3. Check the due date (15 days from today by default) and press **Issue billing statement**. The app numbers the statement (for example `2026-12-001`) and marks the payments **Billed**.
4. Press **Download billing** for the PDF on the company letterhead, ready to send.

| Status | Meaning |
|---|---|
| **Issued** | Sent and waiting for payment. |
| **Delayed** | Still unpaid more than 30 days after it was issued. |
| **Paid** | An administrator pressed **Mark as Paid**. USD statements save that day's exchange rate. |
| **Cancelled** | Withdrawn. Its payments go back to **Ready to bill** so you can issue a corrected statement. |

> [!WARNING]
> Issued statements can't be edited. If one is wrong, **Cancel** it and issue a new one.

### <img src="docs/icons/chart-line.svg" width="30" align="absmiddle" alt=""> &nbsp;7. Keep an eye on things

- **Overview**: start your day here. **Needs attention** lists the most urgent items first.
- **Reports**: revenue collected, win rate, pipeline value, weighted forecast, sales by stage, top clients, and team performance.

<img src="docs/screenshots/reports.jpg" alt="Reports & Analytics" width="100%">

- **Exports**: **Export deals** on Reports, and the export menu on Billing Statements, give you **Excel, CSV, or PDF** files. Excel and PDF files carry the company letterhead.

### <img src="docs/icons/archive.svg" width="30" align="absmiddle" alt=""> &nbsp;8. Archive, don't delete

Old clients, deals, payments, and closed statements can be **archived** (administrators only). Archived records disappear from lists, totals, and reports, but nothing is deleted. Press **Archived** on any page to see them, and **Restore** to bring one back.

> [!NOTE]
> Billed and paid payments can't be archived, so the money trail always stays intact.

### <img src="docs/icons/users.svg" width="30" align="absmiddle" alt=""> &nbsp;9. Manage the team (administrators)

1. Open **Team** and add a person with their full name, Gmail address, and role.
2. They sign in with Google using that address; their account is created on the first sign-in.
3. Change roles or turn access off at any time. Turning access off signs them out immediately.

<br>

## Who can do what

| | Administrator | Sales representative |
|---|:---:|:---:|
| See clients and contacts | <img src="docs/icons/yes.svg" width="20" alt="Yes"> all | <img src="docs/icons/yes.svg" width="20" alt="Yes"> all |
| See deals, payments, and statements | <img src="docs/icons/yes.svg" width="20" alt="Yes"> everyone's | <img src="docs/icons/yes.svg" width="20" alt="Yes"> only their own |
| Create deals | <img src="docs/icons/yes.svg" width="20" alt="Yes"> for anyone | <img src="docs/icons/yes.svg" width="20" alt="Yes"> for themselves |
| Set up payments and issue billing statements | <img src="docs/icons/yes.svg" width="20" alt="Yes"> | <img src="docs/icons/yes.svg" width="20" alt="Yes"> on their own won deals |
| Cancel a billing statement | <img src="docs/icons/yes.svg" width="20" alt="Yes"> | <img src="docs/icons/yes.svg" width="20" alt="Yes"> their own |
| **Mark a statement as Paid** | <img src="docs/icons/yes.svg" width="20" alt="Yes"> | <img src="docs/icons/no.svg" width="20" alt="No"> |
| Archive and restore records | <img src="docs/icons/yes.svg" width="20" alt="Yes"> | <img src="docs/icons/no.svg" width="20" alt="No"> |
| Reassign deals, manage the team | <img src="docs/icons/yes.svg" width="20" alt="Yes"> | <img src="docs/icons/no.svg" width="20" alt="No"> |

## Works on your phone

Every page fits a phone screen: tables turn into cards, the pipeline gets stage tabs and a **Move to…** menu, and the menus stay on screen.

<p align="center">
  <img src="docs/screenshots/phone-overview.jpg" alt="Overview on a phone" width="30%">
  &nbsp;
  <img src="docs/screenshots/phone-pipeline.jpg" alt="Sales Pipeline on a phone" width="30%">
  &nbsp;
  <img src="docs/screenshots/phone-milestones.jpg" alt="Milestones on a phone" width="30%">
</p>

## Quick answers

<details>
<summary><b>Why does a payment's share change after I add more payments?</b></summary>
<br>

A payment's share is always its amount divided by the deal's current contract value. When a renewal or an itemized payment raises the contract value, older payments become a smaller part of it. Their amounts never change.
</details>

<details>
<summary><b>Can I edit a billing statement?</b></summary>
<br>

No. Statements are final once issued, like a printed receipt. **Cancel** the wrong one; its payments go back to **Ready to bill**, and you can issue a corrected statement.
</details>

<details>
<summary><b>Where do the peso values of USD deals come from?</b></summary>
<br>

From a free daily exchange-rate feed, refreshed at most every 12 hours. When a USD statement is marked paid, that day's rate is saved on it, so the amount collected never moves afterwards.
</details>

<details>
<summary><b>I signed in but see nothing.</b></summary>
<br>

Your account isn't on the **Team** page yet, or its access was turned off. Ask an administrator to add you with the same Gmail address you signed in with.
</details>

<details>
<summary><b>Did I lose an archived record?</b></summary>
<br>

No. Nothing is ever deleted. Press **Archived** on that page to find it, then **Restore**.
</details>

## For developers

Run it locally against the Firebase emulators with ready-made test accounts. No live data needed:

```powershell
npm.cmd ci
npm.cmd run emulators
```

Then, in a second terminal:

```powershell
npm.cmd run seed:local
npm.cmd run dev:local
```

Project documentation:

| Document | What it covers |
|---|---|
| [System architecture](docs/ARCHITECTURE.md) | The parts, the three code layers, data flow, security model, build and release |
| [Database design](docs/DATABASE.md) | Every Firestore collection and field, links between them, status lifecycles, indexes |
| [Programming stack](docs/TECH-STACK.md) | Languages, frameworks, libraries, tools and scripts |
| [Developer guide](docs/DEVELOPMENT.md) | Setup and commands, listed below |
| [Final deliverables](docs/deliverables/) | User Manual and Admin Manual (Word and PDF), the presentation slides, and the Week 1 to 3 development progress documentation |

The **[developer guide](docs/DEVELOPMENT.md)** covers:

- the emulators and their test accounts;
- the security rules tests, the browser tests, and the read benchmark;
- CI and automatic deploys;
- Firebase setup;
- statement numbering;
- how payment schedules work out the contract value;
- the project layout.

<br>

<p align="center">
  <img src="docs/icons/code-xml.svg" width="20" align="absmiddle" alt="">
  <sub>Built for <b>EACOMM Corporation</b> · Screenshots use sample data from the local test database · Icons from <a href="https://lucide.dev">Lucide</a> (ISC licence)</sub>
</p>
