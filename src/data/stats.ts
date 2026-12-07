// Statistiques du tableau de bord d'un profil (fonctions pures).

import { occurrencesBetween } from './schedule';
import type { ScheduledSession, SessionLog, WeightEntry } from './types';
import { addDays, isoDate, startOfWeek } from '../lib/format';

export interface WeekSummary {
  /** Lundi de la semaine, AAAA-MM-JJ. */
  weekStart: string;
  /** Séances enregistrées (prévues ou non). */
  done: number;
  durationSec: number;
  /** Séances planifiées dans la semaine. */
  planned: number;
  /** Séances planifiées marquées faites. */
  plannedDone: number;
}

/** Résumé des `weeks` dernières semaines (la plus ancienne d'abord, la semaine en cours en dernier). */
export function weeklySummary(logs: SessionLog[], schedules: ScheduledSession[], now: Date, weeks = 8): WeekSummary[] {
  const first = addDays(startOfWeek(now), -7 * (weeks - 1));
  const out: WeekSummary[] = [];
  for (let i = 0; i < weeks; i++) {
    const start = addDays(first, 7 * i);
    const end = addDays(start, 7);
    const inWeek = logs.filter((l) => l.startedAt >= start.getTime() && l.startedAt < end.getTime());
    const occ = occurrencesBetween(schedules, isoDate(start), isoDate(addDays(start, 6)));
    out.push({
      weekStart: isoDate(start),
      done: inWeek.length,
      durationSec: inWeek.reduce((t, l) => t + l.durationSec, 0),
      planned: occ.length,
      plannedDone: occ.filter((o) => o.status === 'done').length,
    });
  }
  return out;
}

/** Indice de masse corporelle, arrondi au dixième. */
export function bmi(kg: number | undefined, heightCm: number | undefined): number | null {
  if (!kg || !heightCm || kg <= 0 || heightCm <= 0) return null;
  const m = heightCm / 100;
  return Math.round((kg / (m * m)) * 10) / 10;
}

/** Catégorie de l'OMS pour un adulte. */
export function bmiCategory(v: number): string {
  if (v < 18.5) return 'Insuffisance pondérale';
  if (v < 25) return 'Corpulence normale';
  if (v < 30) return 'Surpoids';
  return 'Obésité';
}

export function ageFrom(birthYear: number | undefined, now: Date): number | null {
  return birthYear ? now.getFullYear() - birthYear : null;
}

export function birthYearFromAge(age: number, now: Date): number {
  return now.getFullYear() - age;
}

/** Dernière pesée (les pesées sont triées par date). */
export function latestWeight(list: WeightEntry[]): WeightEntry | undefined {
  return [...list].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
}
