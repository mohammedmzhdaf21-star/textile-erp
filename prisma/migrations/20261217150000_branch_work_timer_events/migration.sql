-- Remember each play and pause so task history can show those times.
ALTER TABLE "branch_works" ADD COLUMN "timerEvents" JSONB NOT NULL DEFAULT '[]';
