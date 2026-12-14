# SDMS Shop, User and Contact Display Update Report

**Date:** 12 December 2026  
**Oracle target:** `SMARTDISCOUNT` / `XEPDB1`  
**Result:** Approved shop and user display updates committed and verified. Customer phone records were not fabricated.

## Database changes

Preflight inspected the live table columns, constraints, relevant foreign keys and triggers. `SDMS_SHOPS` has the approved `SHOP_ID`, `SHOP_CODE`, `SHOP_NAME`, `ADDRESS`, `PHONE`, `STATUS` and `CREATED_AT` columns. `SDMS_USERS` has `FULL_NAME`, `ROLE_ID`, `SHOP_ID`, account status and credential columns. `APP_CUSTOMERS.PHONE` is nullable. The only update statements changed `SDMS_SHOPS.SHOP_NAME`, `ADDRESS`, `PHONE` and `SDMS_USERS.FULL_NAME`.

| Code / ID | Previous shop name | Previous address | Previous phone | New shop name | New fictional address | New phone |
|---|---|---|---|---|---|---|
| 001 / 6 | simba supermarket | Kigali, Rwanda, kk 437 | 0799884412 | Manhattan Fresh Market | 101 Demo Market Street, New York, NY, United States | +12125550101 |
| 002 / 21 | Dineka supermarket | Kigali, Rwanda, kg 25 | 0790174040 | Westbridge Supermarket | 102 Sample Market Road, London, United Kingdom | +442079460001 |
| 003 / 22 | VISTA SUPERMARKET | Kigali, Rwanda, kg 350 | 078125470 | Marché Bellevue | 103 Rue de la Démonstration, Lyon, France | +33465710001 |
| 004 / 23 | LA COLOMBE SUPERMARKET | souther,nyanza,sn23 | 0799999992 | Rhine Valley Supermarket | 104 Demo Handelsstraße, Berlin, Germany | +493023125001 |
| 005 / 41 | IGIHOZO SUPERMARKET | Kg25 | +250788888564 | Costa Verde Supermarket | 105 Calle Mercado de Demostración, Madrid, Spain | NULL (shown as —) |

Every shop kept its existing ID, code, status and creation timestamp. Oracle verification compared all of those fields before and after, and checked the per-shop sales, products and membership reference counts. Six foreign keys reference `SDMS_SHOPS`; none of their key values were changed. The manager and cashier remain assigned to shop ID 6 (code 001). Central Admin remains unassigned.

| Username | Previous full name | New full name | Role | Shop assignment |
|---|---|---|---|---|
| admin | MUGABE Alexis | Alex Morgan | CENTRAL_ADMIN | NULL |
| manager | MUGISHA Eloge | Daniel Carter | SHOP_MANAGER | 6 |
| cashier | ARSENE DUFITIMANA | Jean Dupont | CASHIER | 6 |

Only `FULL_NAME` was updated for these three user IDs. Password hashes and other credentials were not selected or written. Role IDs, status, user IDs, assignments and creation timestamps were checked and preserved. No users or roles were added or reassigned.

## Phone-number basis

The US, UK, France and Germany values use official fiction/drama ranges. `libphonenumber-js/max` parsed each as E.164 and returned the expected country with `isValid() === true`. This validates numbering-plan shape; it does not mean the number is callable or belongs to SDMS.

- US: NANPA reserves 555-0100 through 555-0199 as fictitious, non-working entertainment/advertising numbers ([NANPA](https://www.nanpa.com/numbering/555-line-numbers)).
- UK: Ofcom's London drama range is 020 7946 0000–0999 and its documentation says these numbers will not be allocated to communications providers in the foreseeable future ([Ofcom](https://www.ofcom.org.uk/phones-and-broadband/phone-numbers/numbers-for-drama?language=en)).
- France: ARCEP's audiovisual-fiction roots include 04 65 71; these numbers are not allocated to end users ([ARCEP numbering plan](https://www.arcep.fr/uploads/tx_gspublication/consultation-plan-de-numerotation-2025_Annexe-1-modifiee-diff-officiel.pdf)).
- Germany: Bundesnetzagentur provides Berlin drama numbers (0)30 23125 000–999 for media productions ([Bundesnetzagentur](https://www.bundesnetzagentur.de/DE/Fachthemen/Telekommunikation/Nummerierung/DramaNumbers/artikel.html)).

No suitable official fiction/test range was established for Spain, Burundi, Ghana, Zambia or Rwanda. The published plans checked describe allocated service ranges or future-use reservations, not customer-facing fictional demonstration numbers. The checks used the [CNMC numbering register](https://www.cnmc.es/sectores-que-regulamos/telecomunicaciones/registros-de-numeracion), [Burundi's ITU-published ARCT numbering plan](https://www.itu.int/dms_pub/itu-t/oth/02/02/T02020000220023PDFE.pdf), [Ghana NCA's numbering plan](https://nms-test.nca.org.gh/numbering-plan/), [Zambia's ZICTA plan update published by ITU](https://www.itu.int/dms_pub/itu-t/opb/sp/T-SP-OB.1309-2025-OAS-PDF-E.pdf), and [Rwanda's RURA national numbering plan](https://www.rura.rw/index.php?eID=dumpFile&f=93222&t=f&token=fee41c7a965517a12c3a1f70eafb25dc07400148). No number was guessed for these locations.

The four named customer records were confirmed in `APP_CUSTOMERS` with their specified country/city/email and `PHONE IS NULL`. Because no safe reserved phone value was established, their phone fields remain NULL and customer tables/POS/reports show a neutral em dash. The schema supports NULL in `APP_CUSTOMERS.PHONE`; the display is not a verification claim. Alice Davis (Senegal) retains `+221700000172`, which validated as Senegal E.164. No customer rows were updated.

## Other operational names and history

- All 240 live `APP_CUSTOMERS.FULL_NAME` values match the approved English/French sample-name generator; no other customer-name correction was required.
- `APP_SUPPLIERS` contains zero rows.
- The three current SDMS account names were the Kinyarwanda personal names found in live user records and are now corrected.
- Ten historical sales contain the previous cashier-name snapshots (7 for user 41 and 3 for user 42). The snapshot column was deliberately left untouched. Oracle sales and cashier report queries now resolve the display name from `SDMS_USERS.FULL_NAME` by `CASHIER_USER_ID`, keeping the stored historical record and totals intact. The audit log stores actor IDs, not actor-name snapshots.
- The live Oracle application is in Oracle mode and does not silently switch to mock data when Oracle is unavailable. The explicit mock seed definitions in `backend/src/mockStore.cjs` and the responsive-test shop fixture now use the requested five shop names and locations.
- The original `data/sdms-demo-data.json` was not edited. Its SHA-256 remains `631dc95e93cec98241f0be10b7eee1f61e12bd2e3be1c387b4b6ed6a578bf4e5`; this preserves the previously approved migration-source fingerprint. That archived source still contains its former shop/sales snapshots and is not loaded by the current Oracle-mode application. A future explicit mock-mode reactivation would need its own reviewed display-data copy.
- Product descriptions, Dunnhumby source files, sales amounts, sale details, stock, payments, customer memberships, IDs and foreign-key values were not changed.

## Reversal and transaction evidence

The change is reversible with [update_shop_user_display_data.cjs](../scripts/update_shop_user_display_data.cjs). Before DML, the script writes the previous and intended display values to [the ignored row backup](../data/sdms-display-update-backup-2026-12-12T15-53-11-762Z-b94935ff.json). It updates in one Oracle transaction, verifies the resulting rows and reference counts, then commits. The backup contains no password hashes or credential fields. If a later rollback is needed, run:

```powershell
node scripts\update_shop_user_display_data.cjs --rollback data\sdms-display-update-backup-2026-12-12T15-53-11-762Z-b94935ff.json
```

Rollback refuses to proceed if any affected display record, count or captured shop relationship no longer matches the committed after-state.

## Verification and tests

- Live preflight passed for the intended schema/service, exact five shop codes, three usernames/roles, manager/cashier assignment to shop ID 6, admin NULL assignment, customer identity preconditions and enabled/validated user foreign keys.
- Oracle committed 5 shop display updates and 3 user full-name updates. It updated 0 customer rows. Shop/user IDs, status, roles, assignments, creation timestamps, customer rows, operational counts and captured shop references were verified unchanged.
- `libphonenumber-js/max`: all four reserved shop numbers valid and matched the expected country; Spain intentionally remains NULL. Alice Davis's existing Senegal number remained valid.
- `scripts/test_app_auth_roles_http.cjs`: passed 33 HTTP checks, including Oracle health, all three role scopes, all five shop display values, historical sales/payment/cashier-report name resolution, chatbot role restrictions and a read-only sale quote. It reported `databaseWrites: false`; password login was not tested.
- `scripts/test_app_oracle_api_rollback.cjs`: passed. Customer/product/membership/policy API write checks ran in a transaction that was rolled back; APP row counts were unchanged. Shop CRUD logic is covered by the automated shop-management tests; actual Oracle shop list/detail reads passed in the HTTP test. No live shop CRUD write was used as a test.
- `node --test tests\*.test.cjs`: 59 passed, 0 failed.
- `npm.cmd run build`: passed. Vite reported its existing large JavaScript chunk advisory (about 936 kB).
- Desktop UI was not manually launched for this task. Password-based login for the three accounts was not exercised; role authorization was exercised with short-lived JWTs tied to the actual Oracle user IDs.

## Remaining limitation

Safe, reserved test phone values are not available for Madrid or for the four specified customer countries from the plans reviewed. Those five database phone fields therefore remain NULL and display as `—`. A tester requiring call-capable phone data must provide verified numbers or approve another safe display strategy.
