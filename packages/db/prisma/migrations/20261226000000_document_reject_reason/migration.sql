-- Motif de refus d'une fiche, visible par le pointeur qui l'a déposée
ALTER TABLE "documents" ADD COLUMN "reject_reason" TEXT;
