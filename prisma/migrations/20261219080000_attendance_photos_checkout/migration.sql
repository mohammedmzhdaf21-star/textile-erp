ALTER TABLE "attendance_records" ADD COLUMN "checkInPhoto" TEXT;
ALTER TABLE "attendance_records" ADD COLUMN "checkedOutAt" TIMESTAMP(3);
ALTER TABLE "attendance_records" ADD COLUMN "checkOutPhoto" TEXT;

ALTER TABLE "branch_greeting_queues" ADD COLUMN "currentEmployeeId" TEXT;
