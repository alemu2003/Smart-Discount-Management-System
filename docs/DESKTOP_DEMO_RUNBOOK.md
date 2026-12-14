# SDMS integrated desktop demonstration

## Development launch

Run `npm run desktop:dev` from the project directory. It starts the Oracle-authenticated API, Vite, and Electron. The API uses the explicit `SDMS_DATA_MODE=MOCK` setting for operational records. Authentication still checks the existing Oracle account password hashes and issues the existing JWTs. The local data file is `data/sdms-demo-data.json` and survives API restarts.

`npm run electron` also starts the backend itself when no verified SDMS API is already listening on `127.0.0.1:4000`. The Electron main process uses one-instance locking, checks the API identity before reusing it, refuses to compete with an unverified process on the port, and stops only the API child it owns at shutdown.

## Packaged application

The Windows package includes the API source, production dependencies, a copy of the existing demonstration dataset, and `.env.example` placeholders. On first launch, the seeded file is copied once into Electron's user-data directory (`%APPDATA%\SDMS\sdms-demo-data.json`). Later launches use that persistent copy and do not reseed it.

Oracle credentials and the JWT secret are not embedded in the installer. Copy the already-configured project `.env` securely to `%APPDATA%\SDMS\.env` before launching the installed app. The packaged app reports the required path if configuration is missing; `.env.example` contains placeholders and is not an authentication configuration. Keep the current database connection and JWT secret values unchanged. The backend loads the external file and uses the user-data directory as its working directory.

The packaged renderer uses the secure `sdms://app` scheme, which is allow-listed by the loopback API for CORS. The existing window, branding, renderer isolation, JWT flow, and local API binding are retained.

## Safe demo reset

Only Central Admin sees the reset tool in Settings. It requires the exact phrase `RESET DEMO DATA`. It resets demonstration records only. It does not call Oracle data-reset operations. For tests, use a temporary `SDMS_MOCK_DATA_FILE` path so the persistent user dataset remains unchanged.

## Verification scope

Automated Node tests verify deterministic seed counts, relationships, sale/discount math, persistence, authorization policies, provider no-fallback, and packaging configuration. Actual Oracle account sign-ins, interactive page traversal, and opening downloaded PDFs still require a live desktop session with access to the existing users' passwords; those secrets are not stored in plaintext by the application or included in this repository.
