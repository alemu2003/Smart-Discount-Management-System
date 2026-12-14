# SDMS Tester Installation Guide

> **Distribution hold:** No current installer has been produced. The executable already in `release/` is stale and must not be installed or shared as this release. A central HTTPS API and its infrastructure are also not deployed. Use this guide only after the release owner supplies a verified current installer and approved server endpoint.

## What testers need

- A supported 64-bit Windows computer.
- A current installer and matching SHA-256 received through the approved delivery channel.
- An approved HTTPS SDMS API address from the administrator.
- Corporate VPN/private network access if the service is private.
- An application account for the assigned role: Central Admin, Shop Manager, or Cashier.

Testers do not need Oracle software, Node.js, Ollama, or database credentials. The desktop must not connect directly to Oracle.

## Installation and first connection

1. Verify the installer SHA-256 against the value provided separately by the release owner. Do not use the stale artifact referenced in the installer report.
2. Run the approved installer and follow the setup prompts.
3. Launch SDMS from its installed Start Menu or desktop shortcut.
4. On first launch, enter the exact HTTPS API address provided by the administrator, such as `https://sdms.example.org/api`. Do not add a username, password, token, query string or fragment.
5. Choose **Test connection**. Continue only when the screen confirms the secure API and Oracle connection. A certificate, network, service or Oracle failure must be reported to the administrator; do not bypass TLS warnings.
6. Save the endpoint and sign in using the SDMS application account. No Oracle credential is entered or stored on the tester computer.

The endpoint is stored as a nonsecret configuration at `%APPDATA%\SDMS\api-config.json`. It is not an authentication token or a database credential. Use only the endpoint communicated through your organization's trusted channel.

## Roles and features

- **Central Admin:** permitted system-wide administration and reporting.
- **Shop Manager:** operations scoped to the assigned active shop.
- **Cashier:** POS and cashier-authorized views scoped to the assigned shop/account.

The app uses Oracle-backed API routes. Operational customers are stored in `APP_CUSTOMERS`; operational sales use `APP_SALES` and related APP tables. Do not treat historical baskets as current sales. The authenticated assistant is available across dashboards; fixed supported help and summary questions work without Ollama. General natural-language questions require the administrator's central Ollama/model service and may return a clear unavailable response when it is offline.

The connection indicator is shown on login and in the workspace. If the central server disconnects, SDMS reports an unavailable state and API actions fail visibly. It must not switch to mock or prototype business records.

## Troubleshooting

1. Confirm the organization VPN/private network is connected.
2. Check the API address exactly with the administrator. Do not change it to HTTP and do not bypass certificate errors.
3. If the status says the server is unavailable, contact the administrator to check HTTPS gateway, API process, Oracle health and monitoring.
4. Report version, Windows version, time, role, page and sanitized error. Never send passwords, endpoint tokens, Oracle configuration or customer details.

## Uninstall and data

Uninstall using Windows **Settings → Apps → Installed apps**. The endpoint file contains only the server URL. Follow the administrator's device decommissioning process to remove application configuration. Business records are held by the central Oracle service, not stored as a local mock database.

## Release limitations

Central API hosting, DNS, TLS certificate, VPN/firewall policy, server-side Oracle secret storage, least-privilege account and Ollama/model hosting must be configured and tested before external testers connect. The current Windows installer build is blocked by the documented WinCodeSign symbolic-link privilege failure. No clean-computer installation or real remote API test is claimed yet.
