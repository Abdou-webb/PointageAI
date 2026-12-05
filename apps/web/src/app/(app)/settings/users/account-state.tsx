export function AccountState({ active, lockedUntil }: { active: boolean; lockedUntil: Date | null }) {
  if (!active) {
    return <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs text-slate-600">Désactivé</span>;
  }
  if (lockedUntil && lockedUntil > new Date()) {
    const time = lockedUntil.toLocaleTimeString("fr-MA", {
      timeZone: "Africa/Casablanca",
      timeStyle: "short",
    });
    return (
      <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">
        Bloqué jusqu&apos;à {time}
      </span>
    );
  }
  return (
    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
      Actif
    </span>
  );
}
