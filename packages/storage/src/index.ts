import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

// Stockage sur disque local : à ~30 fiches par mois, un dossier (sauvegardé par
// rsync) suffit largement. Un stockage S3 pourrait revenir derrière la même interface.

function repoRoot() {
  let dir = process.cwd();
  while (true) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
}

let rootDir: string | undefined;
/** STORAGE_DIR absolu, ou relatif à la racine du dépôt (web et workers tournent dans des dossiers différents). */
function root() {
  if (!rootDir) {
    const v = process.env.STORAGE_DIR ?? "data/files";
    rootDir = path.isAbsolute(v) ? v : path.join(repoRoot(), v);
  }
  return rootDir;
}

function resolveKey(key: string) {
  const full = path.resolve(root(), key);
  if (!full.startsWith(path.resolve(root()) + path.sep)) throw new Error(`clé de stockage invalide : ${key}`);
  return full;
}

/** Clé de stockage : préfixe par mois pour faciliter la purge et les sauvegardes. */
export function storageKey(kind: "scan" | "excel" | "export", sha256: string, filename: string) {
  const ext = filename.includes(".") ? filename.slice(filename.lastIndexOf(".")).toLowerCase() : "";
  const month = new Date().toISOString().slice(0, 7);
  return `${kind}/${month}/${sha256}${ext.replace(/[^.a-z0-9]/g, "")}`;
}

export async function ensureStorage() {
  await mkdir(root(), { recursive: true });
}

export async function putObject(key: string, body: Buffer | string) {
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  // écriture atomique : un fichier à moitié écrit ne doit jamais être lu par le worker
  const tmp = `${full}.${process.pid}.tmp`;
  await writeFile(tmp, body);
  await rename(tmp, full);
}

export async function getObject(key: string): Promise<Buffer> {
  return readFile(resolveKey(key));
}

export async function headObject(key: string) {
  try {
    const s = await stat(resolveKey(key));
    return { size: s.size };
  } catch {
    return null;
  }
}

export async function deleteObject(key: string) {
  await rm(resolveKey(key), { force: true });
}
