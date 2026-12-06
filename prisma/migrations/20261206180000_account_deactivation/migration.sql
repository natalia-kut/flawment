-- When a super admin deactivated the account (is_active false); null while it is active.
ALTER TABLE "User" ADD COLUMN "deactivated_at" TIMESTAMP(3);
