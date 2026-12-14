# SDMS | Smart Discount Management System

SDMS is an Electron desktop application with a React frontend and an Express API backed by Oracle. Tester deployments use **Electron → HTTPS Express API → private Oracle Database 21c XE**. Operational customer and sales data use `APP_CUSTOMERS`, `APP_SALES`, and related APP tables.

## Project structure

```text
SDMS_Desktop_App/
├── frontend/             React + Vite application (`src/`, `public/`, `index.html`)
├── backend/src/          Express API, Oracle logic, auth, chatbot and mock-only development modules
├── database/sql/         Versioned Oracle SQL/PLSQL and historical migration scripts
├── desktop/electron/     Electron main/preload, endpoint setup and desktop assets
├── tests/                Automated unit, API and Electron tests
├── scripts/                Database audit, migration and maintenance utilities
├── data/                 Approved local sample data and backups
├── docs/                 Technical and project reports
├── release/              Local packaging output (not a source directory)
├── package.json          Single root package manifest
└── package-lock.json     Single root dependency lock
```

Frontend modules remain organized by feature files within `frontend/src`; empty placeholder directories were not added. Database scripts retain their numbered domain folders under `database/sql` to preserve deployment order and history.

## Run locally

Requirements: Node.js 20 LTS or newer, npm, and an authorized development Oracle configuration in the root `.env` (gitignored). Oracle credentials belong only in the backend environment, never in `VITE_*` variables or the desktop package.

Install dependencies once from the project root:

```powershell
npm install
```

Start only the frontend:

```powershell
npm run frontend:dev
```

Start only the backend API (requires its authorized Oracle environment):

```powershell
npm run backend:dev
```

Start the backend, frontend, and Electron desktop together:

```powershell
npm run desktop:dev
```

The local API health endpoint is `http://127.0.0.1:4000/api/health`. Local development defaults to Oracle mode; a failed connection does not switch to mock or prototype business data.

## Build and tests

```powershell
npm run build
node --test tests/*.test.cjs
npm run test:responsive
```

The responsive Electron test may be blocked on Windows by the Electron AppContainer ACL issue documented in the completion report; do not weaken Windows security to bypass it. A fresh Windows installer has not been approved for distribution. See [the installer report](docs/SDMS_FINAL_DESKTOP_INSTALLER_REPORT.md).

## Central API deployment

Read [the deployment plan](docs/SDMS_DEPLOYMENT_AND_ORACLE_CONFIGURATION.md) and [the tester guide](docs/SDMS_TESTER_INSTALLATION_GUIDE.md). Testers need an approved HTTPS API endpoint and the required VPN/private route. Oracle credentials stay on the API host, and Oracle TCP 1521 must not be exposed publicly.

See [the final international standardization report](docs/SDMS_FINAL_INTERNATIONAL_STANDARDIZATION_REPORT.md) for Oracle data changes, validation status, folder layout and remaining test limits.

## Data and release safety

Dunnhumby data is retained for historical academic work and is separate from operational APP data. Do not rerun the migration during app installation. No GitHub push, release publication, or installer distribution is authorized by this project work.
