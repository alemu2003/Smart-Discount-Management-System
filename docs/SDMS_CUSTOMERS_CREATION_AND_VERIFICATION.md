# SDMS_CUSTOMERS creation and verification

Execution date: 2026-12-10 (Africa/Johannesburg)

## Scope and result

The approved customer-specific section of `central_admin_operational_schema.sql` was executed in the existing `SMARTDISCOUNT` schema through the application's Oracle connection configuration (`XEPDB1`). A preflight check found no existing customer table, sequence, constraint, or named index. `SDMS_SHOPS` and `SDMS_PRODUCTS` were present. The customer definition has no foreign keys, so no parent-table dependency applies.

Created only the approved customer sequence, table, and two named indexes. Oracle also created the primary-key index and generated NOT NULL check constraints. At table-creation verification the row count was zero. A subsequently approved public-dataset import is recorded below. No application source files were changed.

## SQL executed

```sql
CREATE SEQUENCE SEQ_SDMS_CUSTOMERS START WITH 1 INCREMENT BY 1 CACHE 100 NOCYCLE;

CREATE TABLE SDMS_CUSTOMERS (
  CUSTOMER_ID NUMBER DEFAULT SEQ_SDMS_CUSTOMERS.NEXTVAL NOT NULL,
  FULL_NAME VARCHAR2(150) NOT NULL,
  PHONE VARCHAR2(30),
  EMAIL VARCHAR2(150),
  DATE_OF_BIRTH DATE,
  STATUS VARCHAR2(10) DEFAULT 'ACTIVE' NOT NULL,
  CREATED_AT TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
  UPDATED_AT TIMESTAMP,
  CONSTRAINT PK_SDMS_CUSTOMERS PRIMARY KEY (CUSTOMER_ID),
  CONSTRAINT CK_SDMS_CUSTOMER_STATUS CHECK (STATUS IN ('ACTIVE','INACTIVE'))
);

CREATE INDEX IX_SDMS_CUSTOMERS_NAME ON SDMS_CUSTOMERS (UPPER(FULL_NAME));
CREATE INDEX IX_SDMS_CUSTOMERS_PHONE ON SDMS_CUSTOMERS (PHONE);
```

## Verification queries

These read-only dictionary queries were run after DDL:

```sql
SELECT COLUMN_ID, COLUMN_NAME, DATA_TYPE, DATA_LENGTH, DATA_PRECISION,
       DATA_SCALE, NULLABLE, DATA_DEFAULT
FROM USER_TAB_COLUMNS
WHERE TABLE_NAME = 'SDMS_CUSTOMERS'
ORDER BY COLUMN_ID;

SELECT C.CONSTRAINT_NAME, C.CONSTRAINT_TYPE, C.STATUS, C.VALIDATED,
       CC.COLUMN_NAME, C.SEARCH_CONDITION
FROM USER_CONSTRAINTS C
LEFT JOIN USER_CONS_COLUMNS CC
  ON CC.CONSTRAINT_NAME = C.CONSTRAINT_NAME
 AND CC.TABLE_NAME = C.TABLE_NAME
WHERE C.TABLE_NAME = 'SDMS_CUSTOMERS'
ORDER BY C.CONSTRAINT_NAME, CC.POSITION;

SELECT I.INDEX_NAME, I.UNIQUENESS, I.STATUS, IC.COLUMN_POSITION,
       IC.COLUMN_NAME, IE.COLUMN_EXPRESSION
FROM USER_INDEXES I
LEFT JOIN USER_IND_COLUMNS IC ON IC.INDEX_NAME = I.INDEX_NAME
LEFT JOIN USER_IND_EXPRESSIONS IE
  ON IE.INDEX_NAME = I.INDEX_NAME
 AND IE.COLUMN_POSITION = IC.COLUMN_POSITION
WHERE I.TABLE_NAME = 'SDMS_CUSTOMERS'
ORDER BY I.INDEX_NAME, IC.COLUMN_POSITION;

SELECT SEQUENCE_NAME, MIN_VALUE, INCREMENT_BY, CACHE_SIZE, CYCLE_FLAG, LAST_NUMBER
FROM USER_SEQUENCES WHERE SEQUENCE_NAME = 'SEQ_SDMS_CUSTOMERS';

SELECT COUNT(*) AS CUSTOMER_COUNT FROM SDMS_CUSTOMERS;
```

## Actual verification results

- Current schema and service: `SMARTDISCOUNT`, `xepdb1`.
- Table exists: `SDMS_CUSTOMERS`.
- Columns, in order:

| Column | Oracle type | Nullability | Default |
|---|---|---|---|
| `CUSTOMER_ID` | `NUMBER` | NOT NULL | `SMARTDISCOUNT.SEQ_SDMS_CUSTOMERS.NEXTVAL` |
| `FULL_NAME` | `VARCHAR2(150)` | NOT NULL | none |
| `PHONE` | `VARCHAR2(30)` | NULL | none |
| `EMAIL` | `VARCHAR2(150)` | NULL | none |
| `DATE_OF_BIRTH` | `DATE` | NULL | none |
| `STATUS` | `VARCHAR2(10)` | NOT NULL | `'ACTIVE'` |
| `CREATED_AT` | `TIMESTAMP(6)` | NOT NULL | `SYSTIMESTAMP` |
| `UPDATED_AT` | `TIMESTAMP(6)` | NULL | none |

- Primary key: `PK_SDMS_CUSTOMERS (CUSTOMER_ID)`, `ENABLED`, `VALIDATED`.
- Foreign keys: none are specified by the approved customer-table design; none were created.
- Approved unique constraints: none in the customer-table definition. The PK is unique.
- Check constraint: `CK_SDMS_CUSTOMER_STATUS`, `STATUS IN ('ACTIVE','INACTIVE')`, `ENABLED`, `VALIDATED`.
- Oracle generated enabled/validated NOT NULL checks for `CUSTOMER_ID`, `FULL_NAME`, `STATUS`, and `CREATED_AT` (`SYS_C008627` through `SYS_C008630`).
- Indexes: `IX_SDMS_CUSTOMERS_NAME` (`UPPER("FULL_NAME")`), `IX_SDMS_CUSTOMERS_PHONE` (`PHONE`), and PK index `PK_SDMS_CUSTOMERS` (`CUSTOMER_ID`). All report `VALID`; the PK index is unique and the two requested indexes are nonunique.
- Sequence: `SEQ_SDMS_CUSTOMERS`, minimum 1, increment 1, cache 100, `NOCYCLE`.
- Customer row count at the initial post-DDL verification: `0`.
- No `HOUSEHOLD_ID` or `SHOP_ID` column exists.

The preflight found both potential source/reference tables `SDMS_SHOPS` and `SDMS_PRODUCTS`, but the approved customer table does not reference either. No other operational table, historical table, or staging table was targeted. The only DDL issued was the four statements above; Oracle's normal implicit DDL commits apply.

## Application compatibility

The current Express routes at `/api/admin/customers` and `/api/admin/customers/:id` insert/update `FULL_NAME`, `PHONE`, `EMAIL`, `DATE_OF_BIRTH`, and `STATUS`; the database supplies `CUSTOMER_ID` and `CREATED_AT`. This matches the approved table. The existing UI maps those same customer fields. These files were inspected but not modified.

## Approved public dataset import

After the table was created, the user approved importing public customer identifiers with transparent labels. The source was UCI's [Online Retail II dataset](https://archive.ics.uci.edu/dataset/502/online%2Bretail), donated by Daqing Chen, covering real historical transactions for a UK retailer from 2009–2011. UCI identifies `CustomerID` as a customer number and licenses the dataset under CC BY 4.0. The source has no customer names, phone numbers, email addresses, or dates of birth. Its identifiers are not represented as names or current SDMS customers: `FULL_NAME` contains the explicitly approved label `UCI Retail Customer <CustomerID>`, all contact/date fields remain NULL, and `STATUS` is explicitly `INACTIVE` because these are historical identities from another retailer.

The workbook contains 525,461 data rows in `Year 2009-2010` and 541,910 in `Year 2010-2011`. Deduplicating non-null numeric `CustomerID` values across both sheets produced 5,942 unique identifiers (4,383 in the first sheet and 4,372 in the second, with overlap). No transaction, basket, product, price, date, currency, or household records were imported.

Before DML, Oracle reported `COUNT(*) = 0` for `SDMS_CUSTOMERS` and no preexisting UCI labels. One transaction then executed the equivalent of:

```sql
INSERT INTO SDMS_CUSTOMERS (FULL_NAME, STATUS)
VALUES (:full_name, 'INACTIVE');
```

with one bound row per distinct source ID and `:full_name = 'UCI Retail Customer ' || source.CustomerID`. The batch required exactly 5,942 affected rows. Before commit, verification required total rows = 5,942, distinct labels = 5,942, inactive rows = 5,942, and rows with any phone/email/date-of-birth value = 0. All checks passed; the transaction committed.

Post-commit Oracle verification returned:

| Check | Result |
|---|---:|
| `SDMS_CUSTOMERS` total rows | 5,942 |
| Distinct `FULL_NAME` labels | 5,942 |
| Rows with `STATUS='INACTIVE'` | 5,942 |
| Rows with non-null `PHONE`, `EMAIL`, or `DATE_OF_BIRTH` | 0 |
| Insert rows reported by `executeMany` | 5,942 |
| Transaction | Committed |

No other database tables or records were changed by this import. Dataset attribution: Chen, D. (2012), *Online Retail II*, UCI Machine Learning Repository, DOI [10.24432/C5CG6D](https://doi.org/10.24432/C5CG6D), CC BY 4.0.

## User-approved demo profile generation

The public dataset does not contain names, phone numbers, or email addresses. After the user asked for generated profile fields, the 5,942 imported rows were updated in place; no rows were added or deleted. This is **mock/demo profile data**, not real customer contact information. Names are generated from fixed example name lists and have a unique `(Demo NNNN)` suffix. Phone values use the conspicuous non-routable placeholder pattern `000-000-NNNN`. Email values use `demo.uci.<source CustomerID>@customers.invalid`; `.invalid` is reserved and cannot receive mail. This retains the source ID for traceability without pretending it is a real email address. All rows remain `INACTIVE`, all dates of birth remain NULL, and no name or contact field came from the dataset.

The following bound update was applied to exactly the 5,942 rows still carrying their imported `UCI Retail Customer <ID>` labels:

```sql
UPDATE SDMS_CUSTOMERS
SET FULL_NAME = :generated_demo_name,
    PHONE = :placeholder_phone,
    EMAIL = :demo_invalid_email
WHERE CUSTOMER_ID = :customer_id
  AND FULL_NAME LIKE 'UCI Retail Customer %';
```

Oracle reported 5,942 rows updated. The transaction verified 5,942 rows, 5,942 distinct generated names, 5,942 distinct placeholder phone values, 5,942 distinct `.invalid` emails, 5,942 inactive rows, and zero non-null birth dates, then committed. The same values were confirmed after commit. Status, birth date, customer ID, and creation timestamp were not changed by this update.

The Central Admin customer screen now displays a notice identifying these as generated demo profiles and explaining that the phone and email fields are placeholders. It continues to load the values from Oracle through the existing API. Refresh `SMARTDISCOUNT > Tables` in SQL Developer to see the existing `SDMS_CUSTOMERS` table; refresh/open its data view to see the rows. The table was created directly in Oracle, so no separate SQL Developer-only copy is needed.
