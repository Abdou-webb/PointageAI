-- Trois profils seulement : ADMIN, RH, POINTEUR.
-- Les comptes paie et siège existants sont désactivés et rattachés au profil le plus proche,
-- pour garder leurs documents et leurs lignes d'audit.
UPDATE "users" SET "role" = 'RH', "active" = false WHERE "role" = 'PAIE';
UPDATE "users" SET "role" = 'POINTEUR', "active" = false WHERE "role" = 'EMPLOYE';

ALTER TYPE "Role" RENAME TO "Role_old";
CREATE TYPE "Role" AS ENUM ('ADMIN', 'RH', 'POINTEUR');
ALTER TABLE "users" ALTER COLUMN "role" TYPE "Role" USING ("role"::text::"Role");
DROP TYPE "Role_old";

-- Blocage après échecs et invalidation des sessions
ALTER TABLE "users"
  ADD COLUMN "failed_logins" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "locked_until" TIMESTAMP(3),
  ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "sessions_valid_from" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
