import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

const COLORS: Record<string, string> = {
  UPLOADED: "bg-slate-100 text-slate-700",
  PROCESSING: "bg-sky-100 text-sky-800",
  MAPPING_REQUIRED: "bg-violet-100 text-violet-800",
  PREVIEW: "bg-violet-100 text-violet-800",
  TO_REVIEW: "bg-amber-100 text-amber-800",
  VALIDATED: "bg-emerald-100 text-emerald-800",
  REJECTED: "bg-slate-200 text-slate-600 line-through",
  FAILED: "bg-red-100 text-red-800",
  OPEN: "bg-emerald-100 text-emerald-800",
  LOCKED: "bg-amber-100 text-amber-800",
  EXPORTED: "bg-slate-200 text-slate-700",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const t = useTranslations("status");
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
        COLORS[status] ?? COLORS.UPLOADED,
        className,
      )}
    >
      {t(status as never)}
    </span>
  );
}

export function ConfidenceBadge({
  value,
  threshold = 0.85,
}: {
  value: number | null | undefined;
  threshold?: number;
}) {
  if (value == null) return <span className="text-slate-400">—</span>;
  const color = value >= threshold ? "text-emerald-700" : value >= 0.5 ? "text-amber-700" : "text-red-700";
  return <span className={cn("tabular font-medium", color)}>{Math.round(value * 100)} %</span>;
}
