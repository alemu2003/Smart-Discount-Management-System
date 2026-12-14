# SDMS Final Desktop Installer and Delivery Report

> **Status update, 12 December 2026:** Remote endpoint configuration and connection indication are now implemented in source. This does not mean that the central API/infrastructure is deployed, the installer rebuilt, or remote tests passed. Earlier statements below that the current source lacks remote mode are superseded by this update.

Date: 12 December 2026

## Executive status

The source project, security exclusions, delivery documentation, and production frontend build are prepared. The current-source Windows installer is **not ready for delivery**: `npm.cmd run dist:win` reached Electron Builder's executable-resource update but failed while extracting the required `winCodeSign` utility. Windows denied creation of the macOS symlinks in that archive because the process lacks the required symbolic-link privilege. No Windows security settings were changed. The retry was stopped as required.

A prior installer is present in `release/`, but its timestamp predates the latest source packaging changes. It is documented below for identification only and **must not be distributed as the current build**.

## Existing installer artifact (stale)

- Path: `release/SDMS  Smart Discount Management System Setup 1.0.0.exe`
- Absolute path: `D:\COURSES\SQL PL\FINAL PROJECT\SDMS_Desktop_App\release\SDMS  Smart Discount Management System Setup 1.0.0.exe`
- Size: 129,701,774 bytes
- SHA-256: `EF3C15D455FCE638A99A89E3C7E9E443460A5C1BA172D9CD13AD54D4BB4E4E64`
- Timestamp: 12 December 2026 (earlier build; exact time omitted)
- Authenticode: `NotSigned`
- Status: stale artifact, not verified against current source. Do not give it to testers.

The archive inspection recorded in the prior delivery snapshot (`release/win-unpacked/resources/app.asar`, rebuilt at 10:34) is historical and predates the current remote-mode packaging rules. That archive contained the frontend, packaged backend and `.env.example`; it does not verify the current source package. A fresh installer and ASAR inspection are still required.

## Project audit and changes

Reviewed the 12 December production-readiness baseline, README, Electron main/launcher/preload, Vite API configuration, Oracle pool startup, APP PL/SQL README, package configuration, tests, database/sql/documentation tree, existing release outputs, and chatbot completion report.

Changed:

- Expanded `.gitignore` for Node/Vite/Electron generated output, caches, logs, local config, temporary files, database exports/dumps, and private Oracle wallet/key material. .env was preserved; only configuration key names were inspected and no secret values were printed. `.env.example` remains placeholder-only.
- Updated `README.md`, correcting stale database readiness statements and documenting current Oracle-only behavior, tester deployment requirements, and the direct Oracle client topology.
- Disabled DevTools and the application menu in the Electron window. Context isolation, disabled Node integration, sandboxing, packaged loopback backend startup, and no-mock production mode remain.
- Excluded unused user-provisioning/admin scripts and country metadata build utility from packaged server files.
- Added regression assertions for DevTools restriction and package exclusions.
- Added tester, deployment/Oracle, and GitHub release guides.

No Oracle DDL/DML, migration, account changes, or credential changes were performed. No repository was pushed or published.

## Security and repository state

- The actual `.env` remains intact. I inspected configuration key names only; no secret values were printed.
- `.gitignore` excludes `.env` and `.env.*`, while allowing only `.env.example`.
- The source pattern scan found zero matches for selected high-confidence private-key, provider-token, access-key, database-URL credential, and literal-password patterns outside `.env` and `.env.example`. Dependencies and generated binary artifacts were not part of that source scan; the ASAR was separately inspected for inclusion/exclusion paths.
- The packaged ASAR check confirmed `.env` absent, `.env.example` present, backend and frontend present, and demo/mock/provisioning files absent.
- This workspace has no `.git` directory. No index exists, so whether `.env` was tracked in another repository/history cannot be established. There is no origin or commit history available here. No `git init`, commit, or push was performed. See `SDMS_GITHUB_RELEASE_READINESS.md` for required repository initialization and credential-history remediation.
- If any live credential was pushed in the past, rotate/revoke it first; removing `.env` from a later commit does not remove it from Git history.

## Oracle architecture and tester requirements

The current packaged-client source supports an HTTPS-only API endpoint. It stores only the endpoint URL in `%APPDATA%\SDMS\api-config.json`; Oracle credentials and JWT signing secrets belong only on the API server. Packaged Electron does not start local Express or use a localhost/build-time fallback if runtime endpoint configuration is missing. Local development remains available through `npm run desktop:dev`.

The endpoint setup enforces HTTPS and the normal Electron certificate checks, rejects URL credentials and validates `/api/health`. The endpoint is administrator-supplied; no organization-specific hostname allowlist is encoded because the official DNS name has not been provisioned. The server status badge appears on login and in the authenticated workspace. Existing API route contracts and Oracle role middleware remain in place.

A central API, DNS, TLS certificate, VPN/firewall route, protected server secrets and least-privilege Oracle service account are **not provisioned**. The installer files have source-level exclusions for backend/src/Oracle dependencies, but a fresh installer/ASAR has not been generated and inspected. Remote endpoint health, authentication, role, POS/customer and chatbot tests remain blocked on infrastructure deployment.

## Tests performed


- `node --test tests/*.test.cjs` — passed: 36 tests, 0 failures.
- `npm.cmd run build` — passed; Vite emitted a large-chunk warning (largest JavaScript chunk about 734 kB minified).
- `node scripts/test_app_auth_roles_http.cjs` — passed against configured Oracle mode (read-only). Admin, Manager, and Cashier API scopes passed; forged admin role was rejected; daily/month sales and low-stock intents returned Oracle-backed responses; Manager and Cashier were denied system-wide shop counts; the manager discount lookup returned `Oracle APP_PKG_RULES`. Test reported `databaseWrites: false`. It uses short-lived JWTs for seeded users, not password login.
- Electron ASAR inspection — passed for current unpacked app paths and exclusions described above.
- `npm.cmd run dist:win` — failed on Windows symlink privilege while preparing Electron Builder `winCodeSign`; installer was not regenerated.
- Electron responsive test in the supplied environment — previously failed to launch because the Electron AppContainer sandbox was denied read/execute access to `node_modules/electron/dist`. No ACL changes were made.

## Not performed

The current installer was not installed or launched. The packaged login screen, packaged backend startup against Oracle, password login, all three installed roles, packaged chatbot, clean-computer navigation, restart, and uninstall were not verified. No database login credentials were changed or used for an installer test. A real tester's network/VPN and shared Oracle endpoint are not configured here.

## Required before tester delivery

1. Complete `npm.cmd run dist:win` on an approved Windows build host with the necessary symlink privilege or a vetted pre-populated Electron Builder cache. Do not weaken OS security to force it.
2. Inspect the resulting installer and ASAR again, verify the real `.env` is absent, record fresh size/SHA-256, and sign the installer with the organization certificate.
3. Install and test on a clean Windows tester profile with the deployed HTTPS API and VPN/private route. Verify startup, login, role scopes, chatbot, shutdown/reopen, and uninstall.
4. Provision the central HTTPS API and its server/network/secret requirements documented in `SDMS_DEPLOYMENT_AND_ORACLE_CONFIGURATION.md`; provide the approved DNS endpoint through a trusted channel.
5. Initialize/review the Git repository, confirm `.env` is ignored and unstaged, inspect the full staged diff, and verify history/remote exposure. Do not push without the owner's separate approval.

## Deliverables

- `docs/SDMS_GITHUB_RELEASE_READINESS.md`
- `docs/SDMS_TESTER_INSTALLATION_GUIDE.md`
- `docs/SDMS_DEPLOYMENT_AND_ORACLE_CONFIGURATION.md`
- `docs/SDMS_FINAL_DESKTOP_INSTALLER_REPORT.md`

The Windows installer exists only as the prior stale artifact listed above. The current-source installer, installed-app test, and external tester connection are blocked by the conditions documented in this report.


## Current delivery hold (12 December 2026)

**Do not give the existing `release/*.exe` to testers.** It predates current source and is unsigned. A current-source `npm.cmd run dist:win` attempt failed when Electron Builder's trusted dependency `winCodeSign` 2.6.0 was extracted. The archive contains macOS library symlinks at `darwin/10.12/lib/libcrypto.dylib` and `libssl.dylib`; 7-Zip returned `A required privilege is not held by the client` while trying to create them. The tool was downloaded from Electron Builder's official GitHub release URL, but its normal cache extraction did not complete. No cache was substituted or trusted manually, and no Windows policy/ACL was changed.

Electron Builder's documented `win.signAndEditExecutable: false` bypasses its executable edit/sign pipeline. I did not use it as a workaround: it drops executable metadata/icon editing and the configured signing path, which conflicts with this task's security and release requirements. ASAR integrity embedding is a separate step, but that does not make skipped executable metadata/signing acceptable here. Resolve by running the build in an approved Windows build context with `SeCreateSymbolicLinkPrivilege` (or a vetted, provenance-verified complete builder cache), without changing local security settings. Then regenerate, inspect, checksum, install, and test the resulting installer. See Electron Builder's [Windows build options](https://www.electron.build/win).

The last official-build attempt did not emit a fresh NSIS installer. The previously listed artifact remains stale; its old size/hash are identification information only.

## Central API architecture and current client implementation

Target topology:

`Electron UI → HTTPS API gateway → private Express API → private Oracle 21c XE (XEPDB1)`

The packaged client now supports the remote API boundary. First launch requests the approved HTTPS endpoint; it stores only the normalized URL in `%APPDATA%\SDMS\api-config.json`. HTTP, endpoint credentials, query, fragment and non-`/api` paths are rejected. Electron tests the sanitized `/api/health` endpoint with certificate validation enabled. Packaged startup does not launch Express. Local development still launches its loopback Oracle API. Renderer requests have no localhost/build-time fallback in packaged desktop if the runtime endpoint is absent. The login and authenticated workspace show API/Oracle connectivity.

The desktop package configuration excludes server files, `.env.example`, Oracle driver, Express and selected backend-only packages. This is a build rule and source-level test only; because no fresh installer could be built, final ASAR/package inspection remains outstanding. The endpoint accepts any certificate-valid HTTPS host; the organization hostname allowlist remains open until the production DNS name is chosen. The administrator must give the endpoint through a trusted channel.

No central server, Express deployment, DNS name, TLS certificate, VPN/private network, firewall route, server-side secret storage, least-privilege Oracle account, health monitoring or external test identity has been provisioned in this workspace. No remote HTTPS/API/authentication test is claimed.

For deployment, provision a managed Windows Server/Linux service host in a private network; terminate TLS on an organization DNS name at a reverse proxy/gateway bound to TCP 443; expose only the gateway to approved tester/VPN networks; keep Express on loopback/private interface; allow only the API host to reach Oracle on private TCP 1521. Store the Oracle runtime password and JWT signing secret in an OS-protected vault accessible only to the service identity. Use DBA-reviewed least-privilege grants and verified backups/restore tests. Add login/chat rate limits, request validation, security headers, sanitized logs, certificate renewal and health monitoring. The API role checks must continue deriving identity/shop from Oracle-refreshed authentication; Shop Manager and Cashier scopes must never trust renderer claims.
## Ollama check

This computer has no `ollama` executable and no listener on `127.0.0.1:11434`. The packaged ASAR contains neither Ollama nor model weights. Therefore the previous live Oracle chatbot test proves only the fixed-intent paths; it does not prove general free-form chatbot readiness on a clean tester computer.

No Ollama is needed for deterministic `systemHelpAnswer` workflows or approved `approvedDatabaseQuestion` fast paths (active shops, customer count for admin, sales today/week/month, low stock, memberships, monthly discounts, best sellers and top shops). Questions not matched by those paths invoke `ollamaChat` to classify a help/database request and propose SQL; if Ollama is unavailable the API returns a clear 503 with no mock fallback. Query results still come only from validated Oracle SQL. A central private model service behind Express is preferable to requiring each tester to download a ~1.9 GB local model. It is not configured in this release.

## Git history

This directory has no `.git`, index, remote, or history. It is impossible here to say whether `.env` was tracked or whether any credentials were pushed previously. The local `.env` was preserved and its values were not printed. To initialize only after reviewing the source and excluding generated/private data:

```powershell
git init
git branch -M main
git check-ignore -v .env
git status --short --ignored
git add .gitignore .env.example README.md package.json package-lock.json index.html vite.config.js electron server src public SQL docs tests tools
git diff --cached --check
git status --short
```

Confirm `.env` is absent from `git ls-files`; do not use `git add -f .env`, and do not push until the owner approves the complete staged diff. If any credential could have been pushed in an earlier clone/remote, rotate it before publication and use the repository owner's approved history cleanup/force-push process. No remote history was available to inspect.

## Actual install test status

No current installer was produced, so it was not installed/launched. No login, packaged API, packaged Oracle, installed chatbot, shortcut, restart, or uninstaller test is claimed. Separate clean Windows testing has not occurred. The supplied Electron responsive test is also blocked by the host's AppContainer ACL denial for `node_modules/electron/dist`; that OS ACL was not changed.


## Remote API implementation update

Implemented in current source:

- Packaged Electron mode no longer launches local Express. It asks for an HTTPS API endpoint on first run and writes only the normalized URL to `%APPDATA%\SDMS\api-config.json`.
- The setup form can test `/api/health`; Electron uses its HTTPS network stack and does not bypass certificate checks. Username/password/query/fragment/HTTP endpoints are rejected.
- The renderer receives the endpoint through an isolated preload bridge. Existing `/api` routes and Oracle business logic remain in Express. Local developer mode still starts its loopback API.
- The login view and authenticated top bar display a polled API/Oracle connection status. Failures remain visible; the client does not use a mock fallback.
- Electron Builder file filters now exclude server source, `.env.example`, Oracle driver, Express and the selected backend-only libraries. This packaging rule has source-level verification but still needs validation against a newly generated installer/ASAR.

Not completed / release blockers:

- No central API server, TLS/DNS, VPN/private route, firewall, server-side secret store, or least-privilege Oracle service account has been provisioned. The user/administrator must provide these before testers can connect.
- No real remote HTTPS health, authentication, role, shop-scope, POS/customer or chatbot test is possible until the central API is deployed. No production DB writes or migrations were performed for this implementation.
- The desktop endpoint accepts any syntactically valid HTTPS hostname. The organization-specific hostname allowlist cannot be finalized until the official DNS name is chosen. Administrators must distribute the endpoint through a trusted channel.
- Installer generation remains blocked by the documented `winCodeSign` symlink permission failure. No current installer was generated, hashed, inspected, installed or launched. The old `release/*.exe` remains stale and must not be distributed.
- Ollama is not installed on this development machine. Fixed deterministic intents remain available through Express; general classification requires a centrally reachable model service, which is not configured.
- `.git` metadata/history is absent; no GitHub push or release publication occurred.

Next actions: provision the private server/network requirements in `SDMS_DEPLOYMENT_AND_ORACLE_CONFIGURATION.md`; supply the approved HTTPS hostname; run deployed-API role and chatbot tests; build on an authorized Windows host with the required symbolic-link privilege; inspect/hash/sign/install the fresh installer; then request separate distribution approval.