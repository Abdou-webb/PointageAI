// Files pg-boss (schéma "pgboss" dans la même base PostgreSQL)
export const QUEUES = {
  excel: "excel-import",
  ocr: "ocr",
  maintenance: "maintenance",
} as const;

export interface DocumentJob {
  documentId: string;
}

export interface ProgressEvent {
  documentId: string;
  status: string;
  message?: string;
}

export const TERMINAL_STATUSES = [
  "MAPPING_REQUIRED",
  "PREVIEW",
  "TO_REVIEW",
  "VALIDATED",
  "REJECTED",
  "FAILED",
];
