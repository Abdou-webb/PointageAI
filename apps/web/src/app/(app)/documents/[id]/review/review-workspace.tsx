"use client";

import { useMutation } from "@tanstack/react-query";
import {
  createColumnHelper,
  getCoreRowModel,
  useReactTable,
  type RowSelectionState,
} from "@tanstack/react-table";
import {
  AlertTriangle,
  Ban,
  CheckCheck,
  PenOff,
  RefreshCw,
  Search,
  XCircle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { EntryPatch } from "@pointage/shared";
import { useAsk } from "@/components/ask";
import { ConfidenceBadge, StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { alertText } from "@/lib/alert-text";
import type { DocumentState, EntryProblem, EntryRow } from "@/lib/entries";
import { cn, frDate, hours } from "@/lib/utils";
import { rejectDocument, rejectEntries, reprocessDocument, updateEntry, validateEntries } from "./actions";
import { AddLine, type SheetDay } from "./add-line";
import { TimeInput } from "./time-input";

interface PageInfo {
  page: number;
  width: number;
  height: number;
  hasPreview: boolean;
  gridDetected: boolean;
}

interface Props {
  documentId: string;
  source: "SCAN" | "EXCEL";
  pages: PageInfo[];
  initial: DocumentState;
  employees: { id: string; matricule: string; fullName: string }[];
  absenceCodes: { code: string; label: string }[];
  /** jours couverts par la fiche, pour la saisie d'une ligne oubliée */
  days: SheetDay[];
  threshold: number;
  editable: boolean;
  canReprocess: boolean;
  canRefuse: boolean;
  canAdd: boolean;
}

// champs navigables, dans l'ordre de saisie
const FIELDS = ["employee", "timeIn", "timeOut", "breakMinutes", "absenceCode"] as const;
type Field = (typeof FIELDS)[number];

const CONF: Record<Field, string[]> = {
  employee: ["employee", "matricule", "full_name"],
  timeIn: ["time_in"],
  timeOut: ["time_out"],
  breakMinutes: ["break"],
  absenceCode: ["absence"],
};
const BBOX: Record<Field, string[]> = {
  employee: ["matricule", "full_name"],
  timeIn: ["time_in"],
  timeOut: ["time_out"],
  breakMinutes: ["break"],
  absenceCode: ["absence"],
};

function fieldConfidence(row: EntryRow, f: Field): number | null {
  if (f === "employee" && !row.employeeId) return 0;
  const vals = CONF[f].map((k) => row.fieldConfidence[k]).filter((v): v is number => typeof v === "number");
  return vals.length ? Math.min(...vals) : null;
}

/**
 * À la place de flexRender, qui monte chaque cellule comme un composant : les colonnes étant
 * recréées à chaque rendu, le champ serait remplacé dès le clic et la frappe perdue.
 */
function render<C>(content: ((ctx: C) => ReactNode) | string | undefined, ctx: C): ReactNode {
  return typeof content === "function" ? content(ctx) : content;
}

const key = (id: string, f: Field) => `${id}:${f}`;

export function ReviewWorkspace(props: Props) {
  const tc = useTranslations("common");
  const { documentId, pages, employees, absenceCodes, threshold, editable } = props;
  const t = useTranslations("review");
  const ta = useTranslations("alerts");
  const locale = useLocale();
  const ask = useAsk();
  const router = useRouter();
  const [{ rows, alerts }, setState] = useState(props.initial);
  const [active, setActive] = useState<{ id: string; field: Field } | null>(null);
  const [page, setPage] = useState(pages[0]?.page ?? 1);
  const [zoom, setZoom] = useState(1);
  const [selection, setSelection] = useState<RowSelectionState>({});
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [problems, setProblems] = useState<Record<string, EntryProblem>>({});
  const inputs = useRef(new Map<string, HTMLInputElement | HTMLSelectElement>());
  const imageBox = useRef<HTMLDivElement>(null);

  useEffect(() => setState(props.initial), [props.initial]);

  const isDoubt = useCallback(
    (row: EntryRow, f: Field) => {
      if (row.status !== "TO_REVIEW") return false;
      const c = fieldConfidence(row, f);
      return c != null && c < threshold;
    },
    [threshold],
  );

  const edit = useMutation({
    mutationFn: (patch: EntryPatch) => updateEntry(patch),
    onSuccess: (res) => {
      if (res.ok) {
        setState(res.data);
        setMessage(null);
      } else setMessage({ tone: "error", text: res.error });
    },
  });

  const validate = useMutation({
    mutationFn: (ids: string[] | null) => validateEntries(documentId, ids),
    onSuccess: (res) => {
      if (!res.ok) return setMessage({ tone: "error", text: res.error });
      setState({ rows: res.data.rows, alerts: res.data.alerts });
      setSelection({});
      setProblems(Object.fromEntries(res.data.problems.map((p) => [p.id, p])));
      setMessage({
        tone: res.data.problems.length ? "error" : "ok",
        text: t(res.data.problems.length ? "validatedSome" : "validatedCount", {
          n: res.data.validated,
          problems: res.data.problems.length,
        }),
      });
    },
  });

  const reject = useMutation({
    mutationFn: ({ ids, reason }: { ids: string[]; reason: string }) =>
      rejectEntries(documentId, ids, reason),
    onSuccess: (res) => {
      if (res.ok) {
        setState(res.data);
        setSelection({});
      } else setMessage({ tone: "error", text: res.error });
    },
  });

  const reprocess = useMutation({
    mutationFn: () => reprocessDocument(documentId),
    onSuccess: (res) =>
      setMessage(res.ok ? { tone: "ok", text: t("rereadOk") } : { tone: "error", text: res.error }),
  });

  const refuse = useMutation({
    mutationFn: (reason: string) => rejectDocument(documentId, reason),
    onSuccess: (res) => {
      if (!res.ok) return setMessage({ tone: "error", text: res.error });
      setMessage({ tone: "ok", text: t("refusedOk") });
      router.refresh();
    },
  });

  // une ligne validée d'un mois clos ne se modifie plus
  const locked = (r: EntryRow) => !editable || (r.status === "VALIDATED" && !!r.closedPeriod);

  const send = useCallback(
    (row: EntryRow, patch: EntryPatch) => {
      if (!editable) return;
      const current = row[patch.field as keyof EntryRow];
      if (current === patch.value) return;
      edit.mutate(patch);
    },
    [edit, editable],
  );

  const focusCell = useCallback((id: string, field: Field) => {
    const el = inputs.current.get(key(id, field));
    el?.focus();
    if (el instanceof HTMLInputElement) el.select();
    setActive({ id, field });
  }, []);

  // F8 / Maj+F8 : champ douteux suivant / précédent
  const jumpDoubt = useCallback(
    (dir: 1 | -1) => {
      const cells = rows.flatMap((r) =>
        FIELDS.filter((f) => isDoubt(r, f)).map((f) => ({ id: r.id, field: f })),
      );
      if (!cells.length) return;
      const idx = active ? cells.findIndex((c) => c.id === active.id && c.field === active.field) : -1;
      const next = cells[(idx + dir + cells.length) % cells.length]!;
      focusCell(next.id, next.field);
    },
    [rows, active, isDoubt, focusCell],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F8") {
        e.preventDefault();
        jumpDoubt(e.shiftKey ? -1 : 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [jumpDoubt]);

  // Entrée : même colonne, ligne suivante (comme un tableur)
  const onCellKey = (e: React.KeyboardEvent, rowIdx: number, field: Field) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    (e.target as HTMLElement).blur();
    const next = rows[rowIdx + (e.shiftKey ? -1 : 1)];
    if (next) focusCell(next.id, field);
  };

  const register = (id: string, f: Field) => (el: HTMLInputElement | HTMLSelectElement | null) => {
    if (el) inputs.current.set(key(id, f), el);
    else inputs.current.delete(key(id, f));
  };

  const cellClass = (row: EntryRow, f: Field) =>
    cn(
      "h-8 w-full rounded border border-transparent bg-transparent px-1.5 text-sm tabular max-md:text-end hover:border-slate-300 focus:border-brand-500 focus:bg-white focus:outline-none disabled:text-slate-700",
      isDoubt(row, f) && "cell-doubt",
      active?.id === row.id && active.field === f && "cell-active",
    );

  const fieldLabel: Record<Field, string> = {
    employee: tc("employee"),
    timeIn: t("in"),
    timeOut: t("out"),
    breakMinutes: t("break"),
    absenceCode: t("absence"),
  };

  const col = createColumnHelper<EntryRow>();
  // recréées à chaque rendu : au plus quelques dizaines de lignes, inutile de mémoïser
  const columns = [
    col.display({
      id: "select",
      header: ({ table }) => (
        <input
          type="checkbox"
          aria-label={t("selectAll")}
          checked={table.getIsAllRowsSelected()}
          onChange={table.getToggleAllRowsSelectedHandler()}
        />
      ),
      cell: ({ row }) => (
        <input
          type="checkbox"
          aria-label={t("select")}
          checked={row.getIsSelected()}
          onChange={row.getToggleSelectedHandler()}
        />
      ),
    }),
    col.accessor("employeeId", {
      header: tc("employee"),
      cell: ({ row: { original: r, index } }) => (
        <div className="min-w-48">
          <select
            ref={register(r.id, "employee")}
            className={cellClass(r, "employee")}
            value={r.employeeId ?? ""}
            disabled={locked(r)}
            onFocus={() => setActive({ id: r.id, field: "employee" })}
            onKeyDown={(e) => onCellKey(e, index, "employee")}
            onChange={(e) => send(r, { entryId: r.id, field: "employeeId", value: e.target.value || null })}
          >
            <option value="">— {t("unmatched")} —</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.matricule} · {e.fullName}
              </option>
            ))}
          </select>
          {(r.rawMatricule || r.rawName) && (
            <p className="truncate px-1.5 text-[11px] text-slate-400" title={t("readAs")}>
              {t("readValue", { value: [r.rawMatricule, r.rawName].filter(Boolean).join(" · ") })}
            </p>
          )}
        </div>
      ),
    }),
    col.accessor("workDate", {
      header: tc("date"),
      cell: ({ getValue, row: { original: r } }) => (
        <div className="whitespace-nowrap tabular">
          {frDate(getValue(), { weekday: "short", year: undefined }, locale)}
          {r.closedPeriod && (
            <p className="text-[11px] text-amber-700" title={t("closedDay")}>
              {t("closedTag", { label: r.closedPeriod })}
            </p>
          )}
        </div>
      ),
    }),
    ...(["timeIn", "timeOut"] as const).map((f) =>
      col.accessor(f, {
        header: f === "timeIn" ? t("in") : t("out"),
        cell: ({ row: { original: r, index } }) => (
          <TimeInput
            inputRef={register(r.id, f)}
            className={cn(cellClass(r, f), "w-16")}
            value={r[f]}
            disabled={locked(r)}
            onFocus={() => setActive({ id: r.id, field: f })}
            onKeyDown={(e) => onCellKey(e, index, f)}
            onCommit={(v) => send(r, { entryId: r.id, field: f, value: v })}
          />
        ),
      }),
    ),
    col.accessor("breakMinutes", {
      header: t("break"),
      cell: ({ row: { original: r, index } }) => (
        <input
          ref={register(r.id, "breakMinutes")}
          type="number"
          min={0}
          max={480}
          step={5}
          className={cn(cellClass(r, "breakMinutes"), "w-16")}
          defaultValue={r.breakMinutes}
          key={`${r.id}-b-${r.breakMinutes}`}
          disabled={locked(r)}
          onFocus={() => setActive({ id: r.id, field: "breakMinutes" })}
          onKeyDown={(e) => onCellKey(e, index, "breakMinutes")}
          onBlur={(e) =>
            send(r, {
              entryId: r.id,
              field: "breakMinutes",
              value: Math.max(0, Math.round(Number(e.target.value) || 0)),
            })
          }
        />
      ),
    }),
    col.accessor("nightShift", {
      header: t("night"),
      cell: ({ row: { original: r } }) => (
        <input
          type="checkbox"
          checked={r.nightShift}
          disabled={locked(r)}
          onChange={(e) => send(r, { entryId: r.id, field: "nightShift", value: e.target.checked })}
        />
      ),
    }),
    col.accessor("absenceCode", {
      header: t("absence"),
      cell: ({ row: { original: r, index } }) => (
        <select
          ref={register(r.id, "absenceCode")}
          className={cn(cellClass(r, "absenceCode"), "w-20")}
          value={r.absenceCode ?? ""}
          disabled={locked(r)}
          onFocus={() => setActive({ id: r.id, field: "absenceCode" })}
          onKeyDown={(e) => onCellKey(e, index, "absenceCode")}
          onChange={(e) => send(r, { entryId: r.id, field: "absenceCode", value: e.target.value || null })}
        >
          <option value="" />
          {absenceCodes.map((c) => (
            <option key={c.code} value={c.code} title={c.label}>
              {c.code}
            </option>
          ))}
        </select>
      ),
    }),
    col.accessor("normalHours", {
      header: t("normal"),
      cell: ({ getValue }) => <span className="tabular">{hours(getValue())}</span>,
    }),
    col.display({
      id: "ot",
      header: t("overtimeCols"),
      cell: ({ row: { original: r } }) => (
        <span className="whitespace-nowrap text-xs tabular text-slate-600">
          {[r.overtime25, r.overtime50, r.overtime100].map((v) => hours(v) || "·").join(" / ")}
        </span>
      ),
    }),
    col.accessor("confidence", {
      header: t("conf"),
      cell: ({ row: { original: r } }) => (
        <span className="flex items-center gap-1">
          <ConfidenceBadge value={r.confidence} threshold={threshold} />
          {r.fieldConfidence.signature === 0 && props.source === "SCAN" && (
            <span title={t("noSignature")}>
              <PenOff className="size-3.5 text-slate-400" />
            </span>
          )}
        </span>
      ),
    }),
    col.accessor("status", {
      header: tc("status"),
      cell: ({ row: { original: r } }) => <StatusBadge status={r.status} />,
    }),
  ];

  const table = useReactTable({
    data: rows,
    columns,
    getRowId: (r) => r.id,
    state: { rowSelection: selection },
    onRowSelectionChange: setSelection,
    getCoreRowModel: getCoreRowModel(),
  });

  const selectedIds = Object.keys(selection).filter((k) => selection[k]);
  const doubtCount = rows.reduce((n, r) => n + FIELDS.filter((f) => isDoubt(r, f)).length, 0);
  const toReview = rows.filter((r) => r.status === "TO_REVIEW").length;
  const lateCount = rows.filter((r) => r.status === "TO_REVIEW" && r.closedPeriod).length;
  const current = pages.find((p) => p.page === page);

  // zones lues pour la page affichée
  const boxes = useMemo(() => {
    if (!current) return [];
    return rows.flatMap((r) => {
      if ((r.bbox.page ?? 1) !== page) return [];
      return FIELDS.flatMap((f) =>
        BBOX[f].flatMap((k) => {
          const b = r.bbox[k];
          return Array.isArray(b) && b.length === 4 ? [{ id: r.id, field: f, k, b: b as number[] }] : [];
        }),
      );
    });
  }, [rows, page, current]);

  // garder la zone active visible quand on navigue dans la grille
  useEffect(() => {
    if (!active || !imageBox.current) return;
    const el = imageBox.current.querySelector<HTMLElement>(`[data-box="${active.id}:${active.field}"]`);
    el?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
  }, [active]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-600">
          {t("summary", { n: rows.length, pending: toReview })}{" "}
          <span className={doubtCount ? "font-medium text-amber-700" : ""}>
            {t("doubts", { n: doubtCount })}
          </span>
        </span>
        <div className="ms-auto flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => jumpDoubt(1)} disabled={!doubtCount}>
            <Search /> {t("nextDoubt")}
          </Button>
          {editable && (
            <>
              <Button
                size="sm"
                variant="success"
                onClick={() => validate.mutate(selectedIds)}
                disabled={!selectedIds.length || validate.isPending}
              >
                <CheckCheck /> {t("validateSelected")} ({selectedIds.length})
              </Button>
              <Button
                size="sm"
                onClick={() => validate.mutate(null)}
                disabled={!toReview || validate.isPending}
              >
                <CheckCheck /> {t("validateAll")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!selectedIds.length}
                onClick={async () => {
                  const reason = await ask({
                    title: t("rejectTitle", { n: selectedIds.length }),
                    text: t("rejectText"),
                    action: t("reject"),
                    danger: true,
                    reason: { label: t("reason"), min: 3 },
                  });
                  if (reason) reject.mutate({ ids: selectedIds, reason });
                }}
              >
                <XCircle /> {t("reject")}
              </Button>
            </>
          )}
          {props.canAdd && (
            <AddLine
              documentId={documentId}
              days={props.days}
              employees={employees}
              absenceCodes={absenceCodes}
              rows={rows}
              onAdded={(state, text) => {
                setState(state);
                setMessage({ tone: "ok", text });
                // la fiche peut repasser « à valider »
                router.refresh();
              }}
            />
          )}
          {props.canRefuse && (
            <Button
              size="sm"
              variant="outline"
              disabled={refuse.isPending}
              onClick={async () => {
                const reason = await ask({
                  title: t("refuseTitle"),
                  text: t("refuseText"),
                  action: t("refuse"),
                  danger: true,
                  reason: { label: t("refuseReason"), min: 3 },
                });
                if (reason) refuse.mutate(reason);
              }}
            >
              <Ban /> {t("refuse")}
            </Button>
          )}
          {props.canReprocess && (
            <Button
              size="sm"
              variant="ghost"
              disabled={reprocess.isPending}
              onClick={async () => {
                const question = { title: t("rereadTitle"), text: t("rereadText"), action: t("reread") };
                if ((await ask(question)) != null) reprocess.mutate();
              }}
            >
              <RefreshCw /> {t("reread")}
            </Button>
          )}
        </div>
      </div>

      {message && (
        <p
          className={cn(
            "rounded-md px-3 py-2 text-sm",
            message.tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700",
          )}
        >
          {message.text}
        </p>
      )}

      {lateCount > 0 && (
        <p className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          {t("late", { n: lateCount })}
        </p>
      )}
      {alerts.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle className="size-4 shrink-0" /> {t("alerts", { n: alerts.length })}
          </p>
          <ul className="mt-1 max-h-32 list-disc overflow-auto ps-10 text-xs">
            {alerts.map((a) => (
              <li key={`${a.employeeId}-${a.kind}-${a.when}`}>
                {a.matricule} · {a.fullName} : {alertText(ta, a)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className={cn("grid gap-4", current?.hasPreview && "xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]")}>
        {current?.hasPreview && (
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
              {pages.length > 1 &&
                pages.map((p) => (
                  <Button
                    key={p.page}
                    size="sm"
                    variant={p.page === page ? "default" : "outline"}
                    onClick={() => setPage(p.page)}
                  >
                    p. {p.page}
                  </Button>
                ))}
              {!current.gridDetected && <span className="text-xs text-amber-700">{t("noGrid")}</span>}
              <div className="ms-auto flex gap-1">
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={t("zoomOut")}
                  onClick={() => setZoom((z) => Math.max(1, z - 0.5))}
                >
                  <ZoomOut />
                </Button>
                <span className="w-12 self-center text-center text-xs tabular">
                  {Math.round(zoom * 100)} %
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={t("zoomIn")}
                  onClick={() => setZoom((z) => Math.min(4, z + 0.5))}
                >
                  <ZoomIn />
                </Button>
              </div>
            </div>
            <div ref={imageBox} className="max-h-[75vh] overflow-auto bg-slate-100" dir="ltr">
              <div className="relative" style={{ width: `${zoom * 100}%` }}>
                <img
                  src={`/api/documents/${documentId}/file?preview=${page}`}
                  alt={t("page", { n: page })}
                  className="block w-full select-none"
                  draggable={false}
                />
                {boxes.map(({ id, field, k, b }) => {
                  const row = rows.find((r) => r.id === id)!;
                  const on = active?.id === id && active.field === field;
                  return (
                    <button
                      key={`${id}-${k}`}
                      data-box={`${id}:${field}`}
                      type="button"
                      title={`${row.employeeLabel ?? row.rawName ?? ""} — ${fieldLabel[field]}`}
                      onClick={() => focusCell(id, field)}
                      className={cn(
                        "absolute rounded-sm border transition-colors",
                        on
                          ? "z-10 border-2 border-brand-500 bg-brand-500/15"
                          : isDoubt(row, field)
                            ? "border-amber-500 bg-amber-300/25"
                            : "border-emerald-500/40 hover:bg-emerald-300/20",
                      )}
                      style={{
                        left: `${(b[0]! / current.width) * 100}%`,
                        top: `${(b[1]! / current.height) * 100}%`,
                        width: `${((b[2]! - b[0]!) / current.width) * 100}%`,
                        height: `${((b[3]! - b[1]!) / current.height) * 100}%`,
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="table-cards w-full border-collapse text-sm">
            <thead className="sticky top-0 z-10">
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((h) => (
                    <th
                      key={h.id}
                      className="border-b border-slate-200 bg-slate-50 px-2 py-2 text-start text-xs font-semibold text-slate-500"
                    >
                      {render(h.column.columnDef.header, h.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.length === 0 && (
                <tr>
                  <td colSpan={columns.length} className="px-3 py-10 text-center text-slate-400">
                    {t("noLines")}
                  </td>
                </tr>
              )}
              {table.getRowModel().rows.map((row) => {
                const problem = problems[row.id];
                return (
                  <Fragment key={row.id}>
                    <tr
                      className={cn(
                        !problem && "border-b border-slate-100",
                        row.original.status === "REJECTED" && "opacity-50",
                        active?.id === row.id && "bg-brand-50/50",
                      )}
                    >
                      {row.getVisibleCells().map((cell) => {
                        const { header, cell: content } = cell.column.columnDef;
                        return (
                          <td
                            key={cell.id}
                            data-label={typeof header === "string" ? header : undefined}
                            className="px-1.5 py-1 align-top"
                          >
                            {render(content, cell.getContext())}
                          </td>
                        );
                      })}
                    </tr>
                    {problem && (
                      <tr className="border-b border-slate-100">
                        <td colSpan={columns.length} className="px-3 pb-2 text-xs text-red-700">
                          {problem.message}
                          {problem.documentId && (
                            <Link
                              href={`/documents/${problem.documentId}/review`}
                              target="_blank"
                              className="ms-2 font-medium underline"
                            >
                              {t("compare")}
                            </Link>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-slate-400">{t("keys")}</p>
    </div>
  );
}
