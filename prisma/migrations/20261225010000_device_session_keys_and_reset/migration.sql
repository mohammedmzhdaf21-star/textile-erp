-- AlterTable
ALTER TABLE "sessions" ADD COLUMN "deviceKey" VARCHAR(64);

-- CreateIndex
CREATE INDEX "sessions_deviceKey_idx" ON "sessions"("deviceKey");

-- Sign out every account except the system admin, and require approval again.
UPDATE "sessions"
SET "revokedAt" = CURRENT_TIMESTAMP
WHERE "revokedAt" IS NULL
  AND "employeeId" IN (
    SELECT "id" FROM "employees" WHERE "role" <> 'ADMIN'
  );

UPDATE "device_sign_in_requests"
SET
  "status" = 'REJECTED',
  "approvedAt" = NULL,
  "approvedById" = NULL,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "status" = 'APPROVED'
  AND "employeeId" IN (
    SELECT "id" FROM "employees" WHERE "role" <> 'ADMIN'
  );
