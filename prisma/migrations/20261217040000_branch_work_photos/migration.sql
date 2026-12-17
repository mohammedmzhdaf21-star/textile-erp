CREATE TABLE "branch_work_photos" (
    "id" TEXT NOT NULL,
    "workId" TEXT NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "path" VARCHAR(500) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branch_work_photos_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "branch_work_photos_workId_kind_idx" ON "branch_work_photos"("workId", "kind");

ALTER TABLE "branch_work_photos" ADD CONSTRAINT "branch_work_photos_workId_fkey" FOREIGN KEY ("workId") REFERENCES "branch_works"("id") ON DELETE CASCADE ON UPDATE CASCADE;
