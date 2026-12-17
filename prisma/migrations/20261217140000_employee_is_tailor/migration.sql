-- Sales tailor calls are delivered only to accounts marked as a tailor.
ALTER TABLE "employees" ADD COLUMN "isTailor" BOOLEAN NOT NULL DEFAULT false;
