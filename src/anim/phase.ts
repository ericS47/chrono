// Quel(s) exercice(s) animer pendant une phase d'effort.

import type { Block } from '../data/types';
import type { Phase } from '../engine/phases';
import type { ExerciseId } from './exercises';
import { isExerciseId, matchExercise } from './exercises';

export interface PhaseAnim {
  id: ExerciseId;
  /** Nom tel qu'écrit dans la séance (« 10 burpees »). */
  name: string;
}

/**
 * Exercices reconnus pour une phase : celui du nom de la phase (Tabata, EMOM, créateur…),
 * sinon la liste des exercices du bloc (AMRAP, For Time…). L'exercice choisi dans le créateur passe avant.
 * Rien pendant la préparation et le repos.
 */
export function phaseAnims(ph: Phase | undefined, block: Block | undefined): PhaseAnim[] {
  if (!ph || ph.kind !== 'work') return [];
  // Choisi à la main dans le créateur : prioritaire sur le nom.
  if (isExerciseId(ph.exercise)) return [{ id: ph.exercise, name: ph.label }];
  const own = matchExercise(ph.label);
  if (own) return [{ id: own, name: ph.label }];
  const out: PhaseAnim[] = [];
  for (const e of block?.exercises ?? []) {
    const id = matchExercise(e.name);
    if (id) out.push({ id, name: [e.reps, e.name].filter(Boolean).join(' ') });
  }
  return out;
}

export interface UpcomingAnims {
  /** Nom du bloc de travail à venir, s'il en a un. */
  title?: string;
  list: PhaseAnim[];
}

/**
 * Pendant un repos ou la préparation : exercices animés du bloc qui suit (passage suivant du
 * bloc de travail, répétition suivante de la série, sinon les efforts qui s'enchaînent jusqu'au
 * prochain repos). Rien pendant un effort.
 */
export function upcomingAnims(phases: Phase[], index: number, blocks: (Block | undefined)[]): UpcomingAnims | null {
  const cur = phases[index];
  if (!cur || cur.kind === 'work') return null;
  let j = index + 1;
  while (j < phases.length && phases[j].kind !== 'work') j++;
  const first = phases[j];
  if (!first) return null;
  const same = (p: Phase) =>
    p.blockIndex === first.blockIndex && (
      first.groupId ? p.groupId === first.groupId && p.round === first.round
      : first.seriesId ? p.seriesId === first.seriesId && p.set === first.set
      : p.kind === 'work');
  const out: PhaseAnim[] = [];
  for (let k = j; k < phases.length && same(phases[k]); k++) {
    for (const a of phaseAnims(phases[k], blocks[phases[k].blockIndex])) {
      if (!out.some((o) => o.id === a.id && o.name === a.name)) out.push(a);
    }
  }
  return out.length ? { title: first.groupId ? first.detail : undefined, list: out.slice(0, 8) } : null;
}
