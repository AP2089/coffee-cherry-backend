-- Drop users with removed role before altering enum
DELETE FROM "User" WHERE "role" = 'manager';

CREATE TYPE "UserRole_new" AS ENUM ('admin', 'guest');

ALTER TABLE "User"
  ALTER COLUMN "role" TYPE "UserRole_new"
  USING ("role"::text::"UserRole_new");

DROP TYPE "UserRole";

ALTER TYPE "UserRole_new" RENAME TO "UserRole";
