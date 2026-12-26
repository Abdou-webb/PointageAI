import {
  Children,
  cloneElement,
  isValidElement,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
  type TdHTMLAttributes,
  type ThHTMLAttributes,
} from "react";
import { cn } from "@/lib/utils";

type AnyElement = ReactElement<{ children?: ReactNode; label?: string }>;

const elements = (node: ReactNode) => Children.toArray(node).filter((c) => isValidElement(c)) as AnyElement[];

function text(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  return isValidElement(node) ? text((node as AnyElement).props.children) : "";
}

/** Reporte l'intitulé de chaque colonne sur ses cellules : il s'affiche quand la ligne devient une carte. */
function withLabels(children: ReactNode): ReactNode {
  const parts = elements(children);
  const head = parts.find((p) => p.type === "thead");
  const labels = elements(elements(head?.props.children)[0]?.props.children).map(
    (th) => th.props.label ?? text(th.props.children),
  );
  const label = (node: ReactNode): ReactNode =>
    Children.map(node, (row) => {
      if (!isValidElement(row) || row.type !== "tr") return row;
      const tr = row as AnyElement;
      let i = 0;
      return cloneElement(
        tr,
        undefined,
        Children.map(tr.props.children, (cell) => {
          if (!isValidElement(cell)) return cell;
          const td = cell as AnyElement;
          const label = labels[i++];
          return cloneElement(td, { label: td.props.label ?? label });
        }),
      );
    });
  return Children.map(children, (part) =>
    isValidElement(part) && part.type === "tbody"
      ? cloneElement(part as AnyElement, undefined, label((part as AnyElement).props.children))
      : part,
  );
}

/** Sur téléphone, chaque ligne devient une carte : la première cellule sert de titre. */
export function Table({ className, children, ...props }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="w-full overflow-x-auto">
      <table className={cn("table-cards w-full border-collapse text-sm", className)} {...props}>
        {withLabels(children)}
      </table>
    </div>
  );
}

/** label : intitulé repris sur téléphone quand le contenu de l'en-tête n'est pas du texte. */
export function Th({
  className,
  label: _label,
  ...props
}: ThHTMLAttributes<HTMLTableCellElement> & { label?: string }) {
  return (
    <th
      className={cn(
        "border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 text-start text-xs font-medium uppercase tracking-wide text-slate-500",
        className,
      )}
      {...props}
    />
  );
}

export function Td({
  className,
  label,
  ...props
}: TdHTMLAttributes<HTMLTableCellElement> & { label?: string }) {
  return (
    <td
      data-label={label || undefined}
      className={cn("border-b border-slate-100 px-4 py-2.5 align-middle", className)}
      {...props}
    />
  );
}

export function EmptyRow({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="px-3 py-10 text-center text-sm text-slate-400">
        {children}
      </td>
    </tr>
  );
}
