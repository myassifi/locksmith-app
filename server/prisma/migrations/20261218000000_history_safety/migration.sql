-- Keeps history: job numbers are never reused, deleted parts are archived, removed payments are voided.
-- Adds columns and tightens one foreign key; no rows are deleted or rewritten.

ALTER TABLE "User" ADD COLUMN "lastJobNumber" INTEGER NOT NULL DEFAULT 1000;
UPDATE "User" u SET "lastJobNumber" = j."max"
FROM (SELECT "userId", MAX("jobNumber") AS "max" FROM "Job" GROUP BY "userId") j
WHERE u."id" = j."userId" AND j."max" IS NOT NULL;

ALTER TABLE "InventoryItem" ADD COLUMN "archivedAt" TIMESTAMP(3);
ALTER TABLE "InventoryMovement" DROP CONSTRAINT "InventoryMovement_inventoryItemId_fkey";
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_inventoryItemId_fkey"
  FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

ALTER TABLE "Payment"
  ADD COLUMN "voidedAt" TIMESTAMP(3),
  ADD COLUMN "voidReason" TEXT,
  ADD COLUMN "reference" TEXT;
