"use client";

export function PrintButton({ label }: { label: string }) {
  return (
    <button onClick={() => window.print()} className="rounded bg-brand-600 px-3 py-1 text-white">
      {label}
    </button>
  );
}
