// Brouillons des séances en cours de création ou de modification : gardés sur le
// téléphone à chaque changement, pour ne rien perdre si l'on quitte sans enregistrer.

const PREFIX = 'chrono.brouillon.';
/** Ancien brouillon du créateur (nouvelle séance seulement). */
const LEGACY_KEY = 'chrono.createur.brouillon';
/** Au-delà, un brouillon oublié est supprimé. */
const MAX_AGE = 30 * 24 * 3600_000;

export interface Draft<T = unknown> {
  /** Écran à rouvrir pour reprendre (ex. « /creer », « /editer/abc »). */
  path: string;
  name: string;
  updatedAt: number;
  data: T;
}

export interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
  key(i: number): string | null;
  readonly length: number;
}

const store = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
export function onDraftsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Chemin d'un brouillon : nouvelle séance (créateur ou éditeur) ou séance existante. */
export const draftPath = (screen: 'creer' | 'editer', id?: string) => `/${screen}${id ? `/${id}` : screen === 'editer' ? '/nouvelle' : ''}`;

export function saveDraft<T>(path: string, name: string, data: T, s = store(), now = Date.now()): void {
  try {
    s?.setItem(PREFIX + path, JSON.stringify({ path, name, updatedAt: now, data } satisfies Draft<T>));
    emit();
  } catch {
    /* stockage plein ou indisponible */
  }
}

export function loadDraft<T>(path: string, s = store()): Draft<T> | null {
  try {
    if (!s) return null;
    if (path === '/creer') migrateLegacy(s);
    const raw = s.getItem(PREFIX + path);
    return raw ? (JSON.parse(raw) as Draft<T>) : null;
  } catch {
    return null;
  }
}

export function clearDraft(path: string, s = store()): void {
  try {
    s?.removeItem(PREFIX + path);
    if (path === '/creer') s?.removeItem(LEGACY_KEY);
    emit();
  } catch {
    /* rien à faire */
  }
}

/** Tous les brouillons, le plus récent d'abord (les trop vieux sont supprimés). */
export function listDrafts(s = store(), now = Date.now()): Draft[] {
  if (!s) return [];
  migrateLegacy(s);
  const out: Draft[] = [];
  const keys: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k?.startsWith(PREFIX)) keys.push(k);
  }
  for (const k of keys) {
    try {
      const d = JSON.parse(s.getItem(k) ?? '') as Draft;
      if (now - d.updatedAt > MAX_AGE) s.removeItem(k);
      else out.push(d);
    } catch {
      s.removeItem(k);
    }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

function migrateLegacy(s: Store): void {
  const raw = s.getItem(LEGACY_KEY);
  if (!raw) return;
  s.removeItem(LEGACY_KEY);
  try {
    const d = JSON.parse(raw) as { name?: string; prep: number | null; items: unknown[] };
    if (d.name || d.items?.length) s.setItem(PREFIX + '/creer', JSON.stringify({ path: '/creer', name: d.name ?? '', updatedAt: Date.now(), data: d }));
  } catch {
    /* illisible */
  }
}
