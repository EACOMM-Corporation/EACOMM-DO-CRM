# Programming stack and frameworks

EACOMM CRM is written in **JavaScript (ES modules)** with **JSX** for the screens. It runs in the browser, uses **Firebase** as its backend, and is built and tested with **Node.js** tools.

## At a glance

| Layer | Technology | Version | Why we chose it |
|---|---|---|---|
| Language | JavaScript (ES2023+), JSX | | One language for the whole app; JSDoc types in `src/types.js` give editor checking without a compile step |
| UI framework | **React** | 19 | Component model, hooks for state, and a large ecosystem |
| Build tool | **Vite** | 8 | Instant dev server with hot reload and a fast, small production build |
| Styling | **Tailwind CSS** + plain CSS | 4 | Utility classes for layout, plus design tokens (colours, sizes) in `src/index.css`; CSS modules for a few self-contained pages |
| Backend | **Firebase** (Google Cloud) | JS SDK 13 | Hosting, sign-in and a real-time database with no server to run or maintain |
| Sign-in | Firebase Authentication | | Email and password, and Google sign-in |
| Database | Cloud Firestore | | NoSQL documents, live updates to every screen, all-or-nothing batches and transactions |
| Access control | Firestore Security Rules | rules v2 | Role and ownership checks enforced by Google's servers, not by the browser |
| Hosting | Firebase Hosting | | HTTPS, global CDN, one-command deploys |

## Libraries

| Library | Used for | Where |
|---|---|---|
| `@dnd-kit/core` | Dragging deal cards between pipeline stages | `Dashboard.jsx` |
| `jspdf` | Billing statement PDFs on the company letterhead, and PDF reports | `src/lib/invoicePdf.js` |
| `lucide-react` | Every icon in the app (and in the README) | Throughout |
| `three` | The 3D Workspace ID badge on the Overview page | `Lanyard.jsx`, `WorkspaceLanyard.jsx` |
| Built-in `Intl` | Peso and dollar formatting, Manila dates | `src/lib/format.js`, `src/lib/currency.js` |
| Own Excel writer | `.xlsx` exports with the company letterhead, written without an extra library | `src/lib/xlsx.js` |

## Outside services

| Service | Used for |
|---|---|
| open.er-api.com | The daily USD to PHP rate (no key needed); cached in the browser for 12 hours with a fallback rate |
| Google Fonts | The Barlow, Barlow Condensed and Plus Jakarta Sans typefaces |

## Development tools

| Tool | Used for |
|---|---|
| **Node.js** 24 and npm | Installing packages and running the scripts in `package.json` |
| **oxlint** | Fast linting of every JavaScript file (`npm run lint`) |
| **Firebase CLI** and **Emulator Suite** | Running Authentication and Firestore locally (`npm run emulators`) so development and tests never touch live data |
| `node:test` + the Firebase SDK on the emulators | 37 automated tests of the security rules and of a full deal-to-payment lifecycle (`npm run test:rules`), plus the Firestore read benchmark (`npm run test:reads`) |
| **Playwright** | Browser tests that click through the main flow and the sales-rep limits in Chrome (`npm run test:e2e`) |
| **Git** and **GitHub** | Version control, branches and pull requests |
| **GitHub Actions** | Lint, build and tests on every pull request; automatic deploy to Firebase on every merge to `main` |
| VS Code | Editor; reads the JSDoc types for autocomplete |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the app on the live Firebase project |
| `npm run dev:local` | Starts the app against the local emulators |
| `npm run emulators` | Starts local Authentication and Firestore |
| `npm run seed:local` | Fills the emulators with test accounts and sample records |
| `npm run build` | Builds the production app into `dist/` |
| `npm run lint` | Checks the code with oxlint |
| `npm run test:rules` | Runs the security rules and lifecycle tests on the emulators |
| `npm run test:reads` | Measures Firestore reads per sign-in and checks a busy day against the free limit |
| `npm run test:e2e` | Runs the Playwright browser tests on the emulators |

## Browser support

Any current Chrome, Edge, Firefox or Safari, on desktop or phone. Every page has a phone layout.
