ALTER TABLE "branch_works" ALTER COLUMN "title" TYPE TEXT;
ALTER TABLE "branch_works" ADD COLUMN "requirement" VARCHAR(20) NOT NULL DEFAULT 'required';
