// Ajout en cours de séance (séance du créateur) : une répétition de plus de la série en
// cours, ou un passage de plus du bloc de travail en cours. Pur.

import type { Phase } from './phases';

export type RepeatKind = 'series' | 'group';

const KEY = { series: 'seriesId', group: 'groupId' } as const;
const COUNT = { series: ['set', 'sets'], group: ['round', 'rounds'] } as const;

/** Phases [a, b] de la série (ou du bloc) qui contient la phase `i`. */
function range(phases: Phase[], i: number, kind: RepeatKind): [number, number] | null {
  const key = phases[i]?.[KEY[kind]];
  if (!key) return null;
  const [c] = COUNT[kind];
  const n = (j: number) => phases[j][c] ?? 0;
  let a = i;
  while (a > 0 && phases[a - 1][KEY[kind]] === key && n(a - 1) <= n(a)) a--;
  let b = i;
  while (b < phases.length - 1 && phases[b + 1][KEY[kind]] === key && n(b + 1) >= n(b)) b++;
  return [a, b];
}

export function canRepeat(phases: Phase[], i: number): Record<RepeatKind, boolean> {
  return { series: !!range(phases, i, 'series'), group: !!range(phases, i, 'group') };
}

/** Le bloc de travail compte-t-il ses passages (« Bloc : 2/3 ») ? */
const byPass = (p: Phase) => !!p.steps && !!p.rounds && p.steps === p.rounds && p.step === p.round;

/**
 * Ajoute une répétition de la série (ou un passage du bloc) qui contient la phase `i`, à la fin
 * de celle-ci, précédée de la récupération entre deux répétitions. Les compteurs (série 4/4,
 * bloc 3/3, étapes du bloc) sont mis à jour. Renvoie la nouvelle liste, l'endroit de l'ajout et
 * le nombre de phases ajoutées.
 */
export function repeatOnce(phases: Phase[], i: number, kind: RepeatKind): { phases: Phase[]; at: number; count: number } | null {
  const r = range(phases, i, kind);
  if (!r) return null;
  const [a, b] = r;
  const [c, cs] = COUNT[kind];
  const part = phases.slice(a, b + 1);
  const total = phases[i][cs] ?? 1;
  const last = part.filter((p) => (p[c] ?? 1) === total);
  const first = part.filter((p) => (p[c] ?? 1) === 1);
  // Récupération : ce que la première répétition a de plus que la dernière (repos de fin, récupération).
  const recup = total > 1 ? first.slice(last.length).filter((p) => p.kind === 'rest') : [];
  const n = total + 1;
  const stepsDone = kind === 'series' && last.some((p) => p.steps && !byPass(p));
  const added: Phase[] = [
    ...recup.map((p) => {
      const q: Phase = { ...p, [c]: total, [cs]: n };
      if (kind === 'group' && byPass(p)) Object.assign(q, { step: total, steps: n });
      if (stepsDone && p.steps) q.step = last[0].step;
      return q;
    }),
    ...last.map((p) => {
      const q: Phase = { ...p, [c]: n, [cs]: n };
      if (kind === 'group' && byPass(p)) Object.assign(q, { step: n, steps: n });
      if (stepsDone && p.steps && p.step) q.step = p.step + 1;
      return q;
    }),
  ];
  const out = phases.map((p, j) => {
    if (j < a || j > b) return p;
    const q: Phase = { ...p, [c]: p[c] ?? 1, [cs]: n };
    if (kind === 'group' && byPass(p)) q.steps = n;
    return q;
  });
  // Étapes du bloc (ou de la séance) : une étape de plus, et celles d'après décalées.
  if (stepsDone) {
    const steps = phases[i].steps;
    const g = phases[i].groupId;
    let s = a;
    while (s > 0 && out[s - 1].steps === steps && out[s - 1].groupId === g && !byPass(out[s - 1])) s--;
    let e = b;
    while (e < out.length - 1 && out[e + 1].steps === steps && out[e + 1].groupId === g && !byPass(out[e + 1])) e++;
    for (let j = s; j <= e; j++) {
      out[j] = { ...out[j], steps: (out[j].steps ?? 0) + 1, ...(j > b && out[j].step ? { step: out[j].step! + 1 } : {}) };
    }
    for (const p of added) if (p.steps) p.steps += 1;
  }
  const at = b + 1;
  return { phases: [...out.slice(0, at), ...added, ...out.slice(at)], at, count: added.length };
}
