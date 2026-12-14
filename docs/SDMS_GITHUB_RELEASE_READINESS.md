# SDMS GitHub Release Readiness

Status date: 12 December 2026

## Repository safety

- `.env`, `.env.*` and local Oracle credentials are ignored; `.env.example` is the only allowed `.env` template.
- `node_modules/`, Vite output, Electron release trees, builder caches, logs, temporary files, SQLite/Oracle dump and wallet/key extensions are excluded by `.gitignore`.
- `data/sdms-demo-data.json` remains ignored. It is migration/test input, not production business data.
- The installer and generated `dist/` are local release artifacts and are ignored. Release assets should be attached to a GitHub Release after separate approval; do not commit them into source history.
- The source scan found zero matches for selected strong secret patterns outside `.env` and `.env.example`. This is a pattern scan, not proof that every secret format is absent. The encrypted/package contents still require final inspection.

## Git state and history

There is no `.git` directory in the supplied workspace. Therefore no files are currently tracked here, `.env` tracking status cannot be queried from an index, and no origin, commit history, prior pushes, or leaked historical credentials can be checked. The real `.env` exists locally and must remain local. `.gitignore` has been expanded in preparation for repository initialization. No `git init`, commit, remote configuration, push, or GitHub publication was performed.

Before creating/publishing a repository, initialize it in the intended project root, verify `git check-ignore -v .env`, verify `.env.example` is included, and review `git status --ignored` and the complete staged diff. If any real credential was ever pushed, deleting it from the current tree is insufficient: immediately revoke/rotate it, invalidate related sessions, rewrite Git history using an approved process, coordinate re-clones, and verify all forks/caches/releases.

## Source scope

The project contains React/Vite, Electron, Express/Oracle backend, Oracle SQL and PL/SQL source, ERD and migration documentation, tests, deployment scripts, chatbot, POS, reports, and role access code. Historical Dunnhumby data is distinct from APP operational data. The production baseline is `SDMS_FINAL_PRODUCTION_READINESS_2026-12-12.md`; the current tester and Oracle deployment instructions are linked below.

The Electron package excludes mock API/store code, mock dataset files, maintenance/provisioning utilities, and `.env`. It includes `.env.example`, production frontend assets, Electron code, and the production API. Do not commit Oracle backup/dump files, private wallet material, generated application logs, or local customer exports.

## Build, test, and signing

- Run `node --test tests/*.test.cjs` and `npm run build` before a release.
- Build the installer with `npm run dist:win` on a controlled Windows build host with the required Windows symbolic-link privilege or an approved verified cache.
- Inspect the ASAR and installer for secret files and unwanted development utilities. Compute a SHA-256 checksum and provide it through a trusted delivery channel.
- The existing installer is unsigned and stale; do not publish it. Configure Windows code signing before broad distribution and validate the signed artifact on a clean Windows test computer.
- The Electron responsive test is blocked in this host by the Electron AppContainer ACL. A clean-host install and launch test remain necessary.

## Safe local repository initialization

There is no Git repository metadata in this workspace. After reviewing the source and deciding the local files are ready, the owner can initialize and inspect it without publishing:

```powershell
git init
git branch -M main
git check-ignore -v .env
git status --short --ignored
git add .gitignore .env.example README.md package.json package-lock.json index.html vite.config.js electron server src public SQL docs tests tools
git diff --cached --check
git status --short
git ls-files --error-unmatch .env # must fail; .env must not be tracked
```

Review the entire staged diff and repository visibility before any remote is added. Do not force-add `.env`. Prior remote history cannot be checked from this workspace; rotate any possibly published credential before creating/publishing a repository.

## GitHub recommendation

Use a private GitHub repository for review until the owner approves visibility and all documentation/source receive a final privacy review. Do not push from this task. After approval, publish a newly generated, signed Windows installer as a GitHub Release asset with its SHA-256, version, system requirements, central API/VPN requirements, known limitations, and rollback/revocation instructions. Do not publish Oracle credentials, database dumps/backups, logs, or tester configuration.

## Release blockers

1. No Git metadata exists; repository initialization and history review remain.
2. Prior GitHub exposure cannot be established. Rotate any credential with uncertain exposure.
3. Direct Oracle connectivity stores DB settings on tester computers; central HTTPS API and secure client endpoint configuration are not implemented.
4. No in-app endpoint setup/health screen exists; packaged backend startup is still local-only.
5. Installer install/launch and clean Windows verification were not completed.
6. General chatbot query classification requires Ollama, which is neither installed here nor bundled; fixed Oracle intents do not.

## Additional delivery gate update (12 December 2026)

- Current-source installer generation remains blocked at extraction of Electron Builder's official `winCodeSign` 2.6.0 tool because the process lacks Windows symbolic-link privilege for two macOS library links. No OS setting was changed. `signAndEditExecutable: false` was rejected because it bypasses executable metadata/icon editing and executable signing configuration; do not use it as a hidden workaround.
- The official artifact downloaded by Electron Builder did not become a usable cache. Require an approved build host/context with `SeCreateSymbolicLinkPrivilege` or a vetted verified cache, then regenerate; stale installer remains non-distributable.
- No Git directory/index/remote/history exists. `.env` is ignored by `.gitignore`, but tracked/past-push status cannot be verified here. No repository was published.
- Central HTTPS API is technically compatible with the Express/Oracle routes but is not deployed. The Electron client has no remote API mode or endpoint bootstrap; tester credentials must remain server-side after that work is completed.
- Ollama is not installed/listening on this development computer and is not bundled. Fixed chatbot intents bypass it; general query classification does not. A private central model service is the preferred tester deployment.
- No current installer installation test occurred. Password login and clean-machine compatibility remain unverified.

