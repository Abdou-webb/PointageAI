// Affiché dès le clic, le temps que le serveur rende la page. Sans ce fichier, Next ne
// précharge pas les pages dynamiques et rien ne bouge avant la réponse : sur téléphone,
// avec la latence du réseau, l'application paraît figée.
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Chargement" className="animate-pulse">
      <div className="mb-6 border-b border-slate-200 pb-5">
        <div className="h-7 w-48 rounded bg-slate-200" />
        <div className="mt-2 h-4 w-72 max-w-full rounded bg-slate-100" />
      </div>
      <div className="space-y-4">
        <div className="h-32 rounded-lg border border-slate-200 bg-white" />
        <div className="h-56 rounded-lg border border-slate-200 bg-white" />
      </div>
    </div>
  );
}
