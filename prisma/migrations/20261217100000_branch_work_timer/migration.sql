ALTER TABLE "branch_works" ADD COLUMN "allowedSeconds" INTEGER;
ALTER TABLE "branch_works" ADD COLUMN "timerAccumulatedSeconds" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "branch_works" ADD COLUMN "timerRunningSince" TIMESTAMP(3);
