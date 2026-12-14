# SDMS Deployment and Oracle Configuration

## Current status

The application source now supports the intended topology:

```text
Electron desktop → HTTPS Express API → private Oracle Database 21c XE (XEPDB1)
```

Packaged Electron obtains an HTTPS endpoint through a first-run setup screen, stores only the nonsecret URL at `%APPDATA%\SDMS\api-config.json`, tests `/api/health`, and supplies the API base to the renderer. It does not launch the local API in packaged mode. The client polls health every 30 seconds and shows connection state before login and in the authenticated workspace. Failed requests show errors and do not switch to mock data.

Local development remains supported with `npm run desktop:dev` and its local Express/Oracle service. The remote API is not deployed or reachable from this workspace. Therefore no real remote HTTPS, authentication, role, or business-operation test is claimed.

## Desktop security boundary

- The endpoint must be supplied by the SDMS administrator using the exact HTTPS service address. It may be supplied as a host root or `/api` URL; the client normalizes to `/api` and rejects HTTP, URL credentials, query strings, fragments, and other paths.
- TLS certificate validation is performed by Electron's HTTPS stack. Do not add certificate bypasses or custom trust-all handlers.
- Endpoint configuration contains no account token or Oracle secret. Authentication tokens remain in application memory.
- Electron Builder excludes `backend/src/**/*`, `.env.example`, `oracledb`, Express and listed backend-only packages from the desktop package. Inspect the actual generated ASAR/package before release to confirm exclusions.
- The API must continue using Oracle-refreshed identity, role, user ID and shop ID. Central Admin can access permitted system-wide endpoints; Shop Manager is scoped to the assigned active shop; Cashier is restricted to cashier-authorized operations and their own assigned shop. Never trust role or shop values supplied by renderer request bodies.
- Sales and customer operations remain on `APP_SALES` and `APP_CUSTOMERS` with related APP tables. Existing `SDMS_USERS`, `SDMS_ROLES` and `SDMS_SHOPS` are reused. Do not run migration during deployment.

## Central server requirements (not provisioned here)

1. **Host:** supported, patched Windows Server or Linux VM/container in a controlled private network. Run Node/Express under a dedicated noninteractive service identity and managed service supervisor. Do not run Express as an administrator.
2. **DNS and HTTPS:** organization-owned stable API DNS name; valid TLS certificate with automatic renewal and monitoring. Terminate TLS at a managed reverse proxy/API gateway on TCP 443. Forward to Express over loopback/private interface only; do not expose raw port 4000.
3. **Network:** prefer corporate VPN/private access for testers. Permit authorized tester/VPN networks to reach only the API gateway on 443. Permit only the API host to connect to the Oracle listener on TCP 1521 over the private network. Do not publish Oracle listener, Ollama, or raw Express ports.
4. **Oracle:** connect to the private XEPDB1 service using a dedicated runtime account, not SMARTDISCOUNT/schema-owner or DBA credentials. Have the DBA derive least-privilege grants from actual API queries and required packages. Include APP operational objects and read access to preserved authentication/shop references. Validate grants in a nonproduction restored environment before service rollout.
5. **Secrets:** store Oracle password and `JWT_SECRET` in an OS-protected secret store, managed vault, or protected service configuration accessible only to the service identity. Never place secrets in the desktop, `VITE_*`, endpoint URL, source control, logs, or client support bundles. Rotate secrets under incident procedure.
6. **API hardening:** enforce login and per-route authorization, shop/cashier data scoping, request validation, TLS-only external access, restricted CORS (`sdms://app` and approved local development origins only), login/chat rate limits, request size/timeouts, security headers, sanitized errors, and token expiry. Review proxy forwarding configuration and audit logs before internet/VPN exposure.
7. **Backup/recovery:** configure Oracle RMAN/Data Pump backups under DBA ownership, off-host encrypted retention, alerting on backup failure, documented recovery point/time objectives, and regular isolated restore tests. Take and verify a recoverable backup before any future schema/data change. API deployment itself must have versioned config, rollback package, and secret rotation procedures.
8. **Monitoring:** monitor API process health, HTTPS certificate expiry, `/api/health`, Oracle pool errors/latency, disk/CPU, authentication failures and backup status. The health response must remain sanitized and disclose no database usernames, service names, or connection strings.

## API health and first-run behavior

`GET /api/health` performs `SELECT 1 FROM DUAL` through the Oracle pool. It returns `{"status":"connected"}` on success and a generic unavailable response with HTTP 503 on failure. The endpoint setup screen distinguishes HTTPS/API/Oracle failure and explains certificate/network/server checks. The application retains unavailable state; it does not silently load prototype/mock business data.

The setup screen stores the selected HTTPS URL without credentials. It does not establish that the hostname is organization-owned; administrators must provide the approved address through a trusted channel. A production deployment should add an organization-specific hostname allowlist or distribute a signed policy-configured endpoint once the official DNS name is known.

## Existing API and feature behavior

The frontend continues using existing `/api` routes and response contracts. Backend Oracle business logic remains in Express. The desktop's existing Central Admin, Shop Manager and Cashier route checks and Oracle authorization middleware must be preserved. Customers read/write through `APP_CUSTOMERS`; POS sales through `APP_SALES`, sale details, discounts, payments, audit and associated APP logic. Do not fall back to `SDMS_CUSTOMERS`, prototype data or migration datasets.

Role and business route regression tests can run locally, but remote role and shop-scope testing requires deployed HTTPS API and approved test identities. Use safe read-only tests first. For write tests, use dedicated nonproduction accounts/data and explicit rollback or cleanup validated before execution; do not run test writes against production.

## Chatbot deployment

Authenticated fixed help intents and approved fixed Oracle summaries run through Express and do not require Ollama. Role checks and bound shop/cashier scope must apply to every request. General free-form query classification currently calls `ollamaChat` on the API host. If Ollama is not installed/reachable, the API returns a clear unavailable response; supported fixed intents remain available. No chatbot mock fallback is permitted.

Ollama is not installed/listening on the development machine and is not bundled with Electron. For testers, if general natural-language support is required, deploy Ollama privately on a separately managed host or restricted API-side network, allow access only from Express, pin and review the model, set resource limits and monitoring, and never expose port 11434 publicly. The existing read-only SQL validator, table allowlist, row limits and role scoping must remain in force. A centrally authorized model API is an alternative; any provider key stays server-side. No Ollama/model service is deployed by this project.

## Windows build gate

The current-source installer is not available. Electron Builder `winCodeSign` 2.6.0 extraction fails because Windows denies creation of two archive macOS symlinks without `SeCreateSymbolicLinkPrivilege`. Do not disable executable editing/signing, weaken Windows policy, or use an untrusted prebuilt cache. Build on an authorized Windows host/context with the required privilege or an independently verified complete official cache. Then inspect package contents, checksum, signature, install and test before distribution.

## Deployment acceptance checklist

- [ ] Central server, service identity, private route, firewall, DNS and TLS are provisioned.
- [ ] Least-privilege Oracle account and protected server secrets are reviewed by DBA/security owner.
- [ ] API is reachable only through approved HTTPS/VPN route; Oracle 1521 is not public.
- [ ] `/api/health` and Oracle pool are monitored; response is sanitized.
- [ ] All three roles pass login, route authorization, shop/cashier isolation and API regression checks against the deployed service.
- [ ] POS/customer tests use isolated test data and are rolled back/verified.
- [ ] Fixed chatbot intents pass per-role tests; Ollama available/unavailable behavior is verified if deployed.
- [ ] A current installer passes package inspection, hash/signature review, installation and restart tests.
- [ ] Clean Windows test and outage behavior are recorded before tester distribution.
