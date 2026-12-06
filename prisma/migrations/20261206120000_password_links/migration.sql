-- One-time links to set a password: invitations to accounts a super admin created, and resets.
-- CreateEnum
CREATE TYPE "PasswordLinkKind" AS ENUM ('INVITE', 'RESET');

-- CreateTable
CREATE TABLE "PasswordLink" (
    "token_hash" TEXT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "kind" "PasswordLinkKind" NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordLink_pkey" PRIMARY KEY ("token_hash")
);

-- CreateIndex
CREATE UNIQUE INDEX "PasswordLink_user_id_key" ON "PasswordLink"("user_id");

-- AddForeignKey
ALTER TABLE "PasswordLink" ADD CONSTRAINT "PasswordLink_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
