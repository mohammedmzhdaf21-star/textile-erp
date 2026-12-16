CREATE TABLE "branch_works" (
    "id" TEXT NOT NULL,
    "branchId" VARCHAR(5) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "status" VARCHAR(20) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assignedAt" TIMESTAMP(3),
    "takenById" TEXT,
    "takenAt" TIMESTAMP(3),
    "beforePhotoPath" VARCHAR(500),
    "beforePhotoAt" TIMESTAMP(3),
    "doneCheckedAt" TIMESTAMP(3),
    "afterPhotoPath" VARCHAR(500),
    "afterPhotoAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "branch_works_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "branch_works"
  ADD CONSTRAINT "branch_works_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "branch_works"
  ADD CONSTRAINT "branch_works_takenById_fkey"
  FOREIGN KEY ("takenById") REFERENCES "employees"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "branch_works_branchId_status_idx" ON "branch_works"("branchId", "status");
CREATE INDEX "branch_works_takenById_status_idx" ON "branch_works"("takenById", "status");
