-- SDMS operational field alignment, version 2.
-- Prepared only. Do not run until a DBA has verified a recoverable backup,
-- reviewed every preflight result, and reconciled the live schema.
-- Additive only: this does not touch users, roles, shops, imported history,
-- staging data, or the existing orphan PKG_SDMS_SALES body.
SET SERVEROUTPUT ON
WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK

DECLARE
  n NUMBER;
BEGIN
  FOR r IN (SELECT 'FK_SDMS_CATALOG_CATEGORY' NAME FROM DUAL UNION ALL
            SELECT 'CK_SDMS_CATALOG_COST' FROM DUAL UNION ALL
            SELECT 'CK_SDMS_CATALOG_REORDER' FROM DUAL UNION ALL
            SELECT 'UQ_SDMS_CATALOG_BARCODE' FROM DUAL UNION ALL
            SELECT 'UQ_SDMS_CATALOG_SKU_GLOBAL' FROM DUAL UNION ALL
            SELECT 'IX_SDMS_CATALOG_CATEGORY' FROM DUAL UNION ALL
            SELECT 'IX_SDMS_CUSTOMERS_COUNTRY_CITY' FROM DUAL) LOOP
    SELECT (SELECT COUNT(*) FROM USER_CONSTRAINTS WHERE CONSTRAINT_NAME=r.NAME)
         + (SELECT COUNT(*) FROM USER_INDEXES WHERE INDEX_NAME=r.NAME)
      INTO n FROM DUAL;
    IF n<>0 THEN RAISE_APPLICATION_ERROR(-20800,'V2 object name exists; classify read-only: '||r.NAME); END IF;
  END LOOP;
  SELECT COUNT(*) INTO n FROM USER_TABLES WHERE TABLE_NAME='SDMS_CUSTOMERS';
  IF n<>1 THEN RAISE_APPLICATION_ERROR(-20801,'Expected existing SDMS_CUSTOMERS; stop and inspect.'); END IF;
  SELECT COUNT(*) INTO n FROM USER_TAB_COLUMNS WHERE TABLE_NAME='SDMS_CUSTOMERS' AND COLUMN_NAME IN ('CUSTOMER_ID','FULL_NAME','PHONE','EMAIL','STATUS','CREATED_AT');
  IF n<>6 THEN RAISE_APPLICATION_ERROR(-20802,'SDMS_CUSTOMERS baseline differs from reviewed schema; stop.'); END IF;
  SELECT COUNT(*) INTO n FROM USER_OBJECTS WHERE OBJECT_NAME IN ('SDMS_CATEGORIES','SEQ_SDMS_CATEGORIES');
  IF n<>0 THEN RAISE_APPLICATION_ERROR(-20803,'Category object name already exists; classify it read-only.'); END IF;
  SELECT COUNT(*) INTO n FROM USER_TABLES WHERE TABLE_NAME='SDMS_PRODUCT_CATALOG';
  IF n<>1 THEN RAISE_APPLICATION_ERROR(-20804,'Expected SDMS_PRODUCT_CATALOG from the reviewed base migration.'); END IF;
  SELECT COUNT(*) INTO n FROM USER_TAB_COLUMNS WHERE TABLE_NAME='SDMS_PRODUCT_CATALOG' AND COLUMN_NAME IN ('CATEGORY_ID','DESCRIPTION','COST_PRICE','UNIT_OF_MEASURE','REORDER_LEVEL');
  IF n<>0 THEN RAISE_APPLICATION_ERROR(-20805,'One or more v2 catalogue columns already exist; classify before continuing.'); END IF;
END;
/

-- Existing customer records remain unchanged. Contact/location fields are
-- nullable so imported historical/demo rows are not given fabricated values.
ALTER TABLE SDMS_CUSTOMERS ADD (
  COUNTRY VARCHAR2(100),
  CITY VARCHAR2(100),
  ADDRESS VARCHAR2(300)
);

CREATE SEQUENCE SEQ_SDMS_CATEGORIES START WITH 1 INCREMENT BY 1 CACHE 100 NOCYCLE;
CREATE TABLE SDMS_CATEGORIES (
  CATEGORY_ID NUMBER DEFAULT SEQ_SDMS_CATEGORIES.NEXTVAL NOT NULL,
  NAME VARCHAR2(100) NOT NULL,
  DESCRIPTION VARCHAR2(500) NOT NULL,
  STATUS VARCHAR2(10) DEFAULT 'ACTIVE' NOT NULL,
  CREATED_AT TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
  UPDATED_AT TIMESTAMP,
  CONSTRAINT PK_SDMS_CATEGORIES PRIMARY KEY (CATEGORY_ID),
  CONSTRAINT UQ_SDMS_CATEGORIES_NAME UNIQUE (NAME),
  CONSTRAINT CK_SDMS_CATEGORIES_STATUS CHECK (STATUS IN ('ACTIVE','INACTIVE'))
);

INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Staple foods','Grains, flour, rice, beans and other everyday grocery essentials.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Beverages','Water, juices, soft drinks, tea, coffee and other refreshments.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Household goods','Everyday home essentials and practical household supplies.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Personal care','Skincare, haircare and personal grooming products.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Cleaning supplies','Detergents, disinfectants and household cleaning supplies.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Dairy','Milk, cheese, yoghurt, butter and other dairy essentials.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Bakery','Bread, pastries, cakes and freshly baked products.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Canned foods','Tinned vegetables, preserved foods, sauces and pantry staples.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Snacks','Sweet and savoury snacks, biscuits and convenient treats.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Cooking ingredients','Cooking oils, seasonings, sauces and meal preparation ingredients.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Baby care','Baby food, nappies, wipes and infant care essentials.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Stationery','Exercise books, writing materials and everyday office supplies.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Fruits and vegetables','Fresh fruits, vegetables and everyday produce.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Meat and poultry','Fresh and packaged meat, poultry and related products.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Fish and seafood','Fresh and frozen fish, shellfish and seafood products.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Frozen foods','Frozen vegetables, meats, snacks and ready-to-cook foods.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Toiletries','Oral care, bath products, tissue and personal hygiene essentials.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Pet supplies','Packaged pet food, treats and basic animal care supplies.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Breakfast foods','Breakfast cereals, spreads and other morning meal essentials.');
INSERT INTO SDMS_CATEGORIES (NAME,DESCRIPTION) VALUES ('Health essentials','Basic non-prescription wellness and first aid essentials.');

ALTER TABLE SDMS_PRODUCT_CATALOG ADD (
  CATEGORY_ID NUMBER,
  DESCRIPTION VARCHAR2(500),
  COST_PRICE NUMBER(12,2),
  UNIT_OF_MEASURE VARCHAR2(40),
  REORDER_LEVEL NUMBER(12,3)
);
ALTER TABLE SDMS_PRODUCT_CATALOG ADD CONSTRAINT FK_SDMS_CATALOG_CATEGORY
  FOREIGN KEY (CATEGORY_ID) REFERENCES SDMS_CATEGORIES(CATEGORY_ID);
ALTER TABLE SDMS_PRODUCT_CATALOG ADD CONSTRAINT CK_SDMS_CATALOG_COST
  CHECK (COST_PRICE IS NULL OR COST_PRICE >= 0);
ALTER TABLE SDMS_PRODUCT_CATALOG ADD CONSTRAINT CK_SDMS_CATALOG_REORDER
  CHECK (REORDER_LEVEL IS NULL OR REORDER_LEVEL >= 0);
ALTER TABLE SDMS_PRODUCT_CATALOG ADD CONSTRAINT UQ_SDMS_CATALOG_BARCODE
  UNIQUE (BARCODE);
ALTER TABLE SDMS_PRODUCT_CATALOG ADD CONSTRAINT UQ_SDMS_CATALOG_SKU_GLOBAL
  UNIQUE (SKU);
CREATE INDEX IX_SDMS_CATALOG_CATEGORY ON SDMS_PRODUCT_CATALOG (CATEGORY_ID, STATUS);
CREATE INDEX IX_SDMS_CUSTOMERS_COUNTRY_CITY ON SDMS_CUSTOMERS (COUNTRY, CITY);
COMMIT;

PROMPT V2 objects prepared. Apply only after approved base migration and verified backup.
