"use client";

export function PrintButton() {
  return (
    <button onClick={() => window.print()} className="rounded bg-brand-600 px-3 py-1 text-white">
      Imprimer
    </button>
  );
}
