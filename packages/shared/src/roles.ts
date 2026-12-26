// Trois profils : l'administrateur, la RH (validation, paie, exports) et le pointeur
// de chantier, qui ne fait que déposer la photo ou le scan de sa fiche.
export const ROLES = ["ADMIN", "RH", "POINTEUR"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Administrateur",
  RH: "Gestionnaire RH",
  POINTEUR: "Pointeur",
};

// Une seule table de vérité : utilisée par le middleware, les Server Actions et l'UI.
export const PERMISSIONS = {
  "document:upload": ["ADMIN", "RH", "POINTEUR"],
  // fichiers Excel du siège : réservé aux bureaux, le pointeur n'envoie que des scans
  "excel:import": ["ADMIN", "RH"],
  "document:read": ["ADMIN", "RH", "POINTEUR"],
  "entry:review": ["ADMIN", "RH"],
  "import:map": ["ADMIN", "RH"],
  "period:lock": ["ADMIN", "RH"],
  "period:reopen": ["ADMIN"],
  "export:create": ["ADMIN", "RH"],
  "timesheet:read": ["ADMIN", "RH"],
  "employee:manage": ["ADMIN", "RH"],
  "template:manage": ["ADMIN"],
  "rules:manage": ["ADMIN"],
  "audit:read": ["ADMIN", "RH"],
  "user:manage": ["ADMIN"],
  // agent Qwen sur les données RH : jamais pour le pointeur
  "assistant:use": ["ADMIN", "RH"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | undefined | null, perm: Permission) {
  return !!role && (PERMISSIONS[perm] as readonly Role[]).includes(role);
}

// préfixe de route -> permission requise (le plus long préfixe gagne)
export const ROUTE_PERMISSIONS: [string, Permission][] = [
  ["/upload", "document:upload"],
  ["/print", "document:upload"],
  ["/documents", "document:read"],
  ["/imports", "import:map"],
  ["/timesheets", "timesheet:read"],
  ["/periods", "timesheet:read"],
  ["/tracking", "timesheet:read"],
  ["/employees", "employee:manage"],
  ["/settings/templates", "template:manage"],
  ["/settings/rules", "rules:manage"],
  ["/settings/users", "user:manage"],
  ["/audit", "audit:read"],
  ["/assistant", "assistant:use"],
];

export function permissionForPath(pathname: string): Permission | null {
  let best: [string, Permission] | null = null;
  for (const r of ROUTE_PERMISSIONS) {
    if ((pathname === r[0] || pathname.startsWith(r[0] + "/")) && (!best || r[0].length > best[0].length)) {
      best = r;
    }
  }
  return best?.[1] ?? null;
}

/** Le pointeur ne voit que ses sites ; les autres voient tout. */
export const SITE_SCOPED_ROLES: readonly Role[] = ["POINTEUR"];

// Politique des mots de passe et du blocage, partagée entre le serveur et les formulaires.
export const PASSWORD_MIN_LENGTH = 10;
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

/** null si le mot de passe convient, sinon la raison du refus. */
export function passwordProblem(password: string, email?: string | null): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Au moins ${PASSWORD_MIN_LENGTH} caractères.`;
  if (password.length > 200) return "200 caractères au plus.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Au moins une lettre et un chiffre.";
  const local = email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 3 && password.toLowerCase().includes(local)) {
    return "Le mot de passe ne doit pas contenir l'identifiant.";
  }
  return null;
}
