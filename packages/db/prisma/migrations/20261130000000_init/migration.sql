-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- CreateEnum
CREATE TYPE "SiteType" AS ENUM ('CHANTIER', 'USINE', 'SIEGE');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'RH', 'PAIE', 'POINTEUR', 'EMPLOYE');

-- CreateEnum
CREATE TYPE "TemplateKind" AS ENUM ('SCAN', 'EXCEL');

-- CreateEnum
CREATE TYPE "PeriodStatus" AS ENUM ('OPEN', 'LOCKED', 'EXPORTED');

-- CreateEnum
CREATE TYPE "DocumentSource" AS ENUM ('SCAN', 'EXCEL');

-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('UPLOADED', 'PROCESSING', 'MAPPING_REQUIRED', 'PREVIEW', 'TO_REVIEW', 'VALIDATED', 'REJECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "EntryStatus" AS ENUM ('TO_REVIEW', 'VALIDATED', 'REJECTED');

-- CreateEnum
CREATE TYPE "HolidayKind" AS ENUM ('NATIONAL', 'RELIGIEUX');

-- CreateTable
CREATE TABLE "companies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ice" TEXT,
    "cnss_number" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sites" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT,
    "type" "SiteType" NOT NULL,
    "rules" JSONB,

    CONSTRAINT "sites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" TEXT NOT NULL,
    "matricule" TEXT NOT NULL,
    "cin" TEXT,
    "cnss" TEXT,
    "full_name" TEXT NOT NULL,
    "site_id" TEXT NOT NULL,
    "contract_type" TEXT,
    "monthly_salary" DECIMAL(10,2),
    "hourly_rate" DECIMAL(8,2),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "password_hash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "site_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sheet_templates" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "TemplateKind" NOT NULL,
    "layout" JSONB,
    "column_mapping" JSONB,
    "fingerprint" TEXT,
    "sample_key" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sheet_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_periods" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "PeriodStatus" NOT NULL DEFAULT 'OPEN',
    "locked_at" TIMESTAMP(3),

    CONSTRAINT "pay_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" TEXT NOT NULL,
    "source" "DocumentSource" NOT NULL,
    "filename" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "template_id" TEXT,
    "site_id" TEXT NOT NULL,
    "period_id" TEXT NOT NULL,
    "sheet_date" DATE,
    "uploaded_by" TEXT NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'UPLOADED',
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "purged_at" TIMESTAMP(3),

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "extraction_jobs" (
    "id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "engine" TEXT NOT NULL,
    "engine_version" TEXT,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "extraction_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "extraction_results" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "page" INTEGER NOT NULL,
    "raw" JSONB NOT NULL,
    "avg_confidence" DOUBLE PRECISION,

    CONSTRAINT "extraction_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timesheet_entries" (
    "id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "employee_id" TEXT,
    "raw_matricule" TEXT,
    "raw_name" TEXT,
    "work_date" DATE NOT NULL,
    "time_in" SMALLINT,
    "time_out" SMALLINT,
    "night_shift" BOOLEAN NOT NULL DEFAULT false,
    "break_minutes" SMALLINT NOT NULL DEFAULT 0,
    "declared_minutes" SMALLINT,
    "manual_hours" BOOLEAN NOT NULL DEFAULT false,
    "normal_hours" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "overtime_25" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "overtime_50" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "overtime_100" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "absence_code" TEXT,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "field_confidence" JSONB,
    "bbox" JSONB,
    "row_index" INTEGER,
    "status" "EntryStatus" NOT NULL DEFAULT 'TO_REVIEW',
    "validated_by" TEXT,
    "validated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "timesheet_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "absence_codes" (
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "label_ar" TEXT,
    "paid" BOOLEAN NOT NULL,

    CONSTRAINT "absence_codes_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "holidays" (
    "date" DATE NOT NULL,
    "label" TEXT NOT NULL,
    "kind" "HolidayKind" NOT NULL,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "user_id" TEXT,
    "entity" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "old_value" TEXT,
    "new_value" TEXT,
    "reason" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exports" (
    "id" TEXT NOT NULL,
    "period_id" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "row_count" INTEGER NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" TEXT,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "companies_ice_key" ON "companies"("ice");

-- CreateIndex
CREATE UNIQUE INDEX "sites_company_id_name_key" ON "sites"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "employees_matricule_key" ON "employees"("matricule");

-- CreateIndex
CREATE INDEX "employees_site_id_idx" ON "employees"("site_id");

-- CreateIndex
CREATE INDEX "employees_full_name_trgm_idx" ON "employees" USING GIN ("full_name" gin_trgm_ops);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sheet_templates_fingerprint_key" ON "sheet_templates"("fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "pay_periods_company_id_start_date_key" ON "pay_periods"("company_id", "start_date");

-- CreateIndex
CREATE UNIQUE INDEX "documents_sha256_key" ON "documents"("sha256");

-- CreateIndex
CREATE INDEX "documents_status_idx" ON "documents"("status");

-- CreateIndex
CREATE INDEX "documents_period_id_site_id_idx" ON "documents"("period_id", "site_id");

-- CreateIndex
CREATE INDEX "extraction_jobs_document_id_idx" ON "extraction_jobs"("document_id");

-- CreateIndex
CREATE INDEX "extraction_results_raw_idx" ON "extraction_results" USING GIN ("raw" jsonb_path_ops);

-- CreateIndex
CREATE UNIQUE INDEX "extraction_results_job_id_page_key" ON "extraction_results"("job_id", "page");

-- CreateIndex
CREATE INDEX "timesheet_entries_work_date_idx" ON "timesheet_entries"("work_date");

-- CreateIndex
CREATE INDEX "timesheet_entries_document_id_status_idx" ON "timesheet_entries"("document_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "timesheet_entries_employee_id_work_date_document_id_key" ON "timesheet_entries"("employee_id", "work_date", "document_id");

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_id_idx" ON "audit_log"("entity", "entity_id");

-- CreateIndex
CREATE INDEX "audit_log_at_idx" ON "audit_log"("at");

-- AddForeignKey
ALTER TABLE "sites" ADD CONSTRAINT "sites_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_periods" ADD CONSTRAINT "pay_periods_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "sheet_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "pay_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extraction_jobs" ADD CONSTRAINT "extraction_jobs_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extraction_results" ADD CONSTRAINT "extraction_results_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "extraction_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheet_entries" ADD CONSTRAINT "timesheet_entries_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheet_entries" ADD CONSTRAINT "timesheet_entries_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheet_entries" ADD CONSTRAINT "timesheet_entries_absence_code_fkey" FOREIGN KEY ("absence_code") REFERENCES "absence_codes"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exports" ADD CONSTRAINT "exports_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "pay_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exports" ADD CONSTRAINT "exports_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Contraintes hors Prisma
-- ---------------------------------------------------------------------------

-- Une ligne lue par l'OCR peut être incohérente tant qu'elle est en revue ;
-- une fois validée, sortie > entrée sauf poste de nuit.
ALTER TABLE "timesheet_entries"
  ADD CONSTRAINT "timesheet_entries_minutes_range"
  CHECK ((time_in IS NULL OR time_in BETWEEN 0 AND 1439)
     AND (time_out IS NULL OR time_out BETWEEN 0 AND 1439)
     AND break_minutes >= 0);

ALTER TABLE "timesheet_entries"
  ADD CONSTRAINT "timesheet_entries_validated_shift"
  CHECK (status <> 'VALIDATED'
      OR time_in IS NULL OR time_out IS NULL
      OR time_out > time_in OR night_shift);

-- Même pointage validé depuis deux documents différents (scan + Excel) : interdit.
CREATE UNIQUE INDEX "timesheet_entries_validated_uniq"
  ON "timesheet_entries" (employee_id, work_date, COALESCE(time_in, -1))
  WHERE status = 'VALIDATED' AND employee_id IS NOT NULL;

ALTER TABLE "pay_periods"
  ADD CONSTRAINT "pay_periods_dates" CHECK (end_date >= start_date);

-- Journal d'audit en ajout seul.
CREATE FUNCTION audit_log_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_log est en ajout seul';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_no_update
  BEFORE UPDATE OR DELETE ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
