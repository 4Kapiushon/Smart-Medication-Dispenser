-- Email verification (EMAIL_VERIFICATION_REQUIRED, off by default).
-- Safe on a database that already has users: only nullable columns are added (no table rewrite, no
-- default to fill), and every existing account is marked verified at its creation time, so nobody is
-- locked out when the requirement is switched on later.

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "emailVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "emailVerifyExpiresAt" TIMESTAMP(3),
ADD COLUMN     "emailVerifyTokenHash" TEXT;

-- Backfill: existing accounts count as verified
UPDATE "User" SET "emailVerifiedAt" = "createdAt" WHERE "emailVerifiedAt" IS NULL;

-- CreateIndex
CREATE UNIQUE INDEX "User_emailVerifyTokenHash_key" ON "User"("emailVerifyTokenHash");
