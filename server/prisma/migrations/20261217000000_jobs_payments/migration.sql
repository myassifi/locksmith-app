-- Splits job status from payment status and adds appointments, job numbers and payment records.
-- Only adds columns/tables and rewrites status values; no rows are deleted.

ALTER TABLE "Job"
  ADD COLUMN "jobNumber" INTEGER,
  ADD COLUMN "appointmentTime" TEXT,
  ADD COLUMN "completedAt" TIMESTAMP(3),
  ADD COLUMN "paymentStatus" TEXT NOT NULL DEFAULT 'unpaid';

ALTER TABLE "Job" ALTER COLUMN "status" SET DEFAULT 'scheduled';

CREATE TABLE "Payment" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "method" TEXT NOT NULL,
  "note" TEXT,
  "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Payment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Payment_amount_positive" CHECK ("amountCents" > 0)
);

-- Jobs previously marked "paid" get one payment for their price, so balances stay at zero.
INSERT INTO "Payment" ("id", "userId", "jobId", "amountCents", "method", "note", "paidAt")
SELECT 'migrated-' || "id", "userId", "id", ROUND("price" * 100)::INTEGER, 'unrecorded',
       'Marked paid before payment tracking', "jobDate" + INTERVAL '12 hours'
FROM "Job" WHERE "status" = 'paid' AND "price" > 0;

UPDATE "Job" SET "paymentStatus" = 'paid' WHERE "status" = 'paid';
UPDATE "Job" SET "completedAt" = "jobDate" + INTERVAL '12 hours' WHERE "status" IN ('completed', 'paid');
UPDATE "Job" SET "status" = 'completed' WHERE "status" = 'paid';
UPDATE "Job" SET "status" = 'scheduled' WHERE "status" = 'pending';

UPDATE "Job" AS j SET "jobNumber" = n.number
FROM (
  SELECT "id", 1000 + ROW_NUMBER() OVER (PARTITION BY "userId" ORDER BY "createdAt", "id") AS number
  FROM "Job"
) AS n
WHERE j."id" = n."id";

CREATE UNIQUE INDEX "Job_userId_jobNumber_key" ON "Job"("userId", "jobNumber");
CREATE INDEX "Job_userId_status_idx" ON "Job"("userId", "status");
CREATE INDEX "Job_userId_paymentStatus_idx" ON "Job"("userId", "paymentStatus");
CREATE INDEX "Job_userId_jobDate_idx" ON "Job"("userId", "jobDate");
CREATE INDEX "Payment_userId_paidAt_idx" ON "Payment"("userId", "paidAt");
CREATE INDEX "Payment_jobId_idx" ON "Payment"("jobId");

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
