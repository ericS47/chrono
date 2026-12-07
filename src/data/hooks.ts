import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSettings } from './db';
import { DEFAULT_SETTINGS } from './defaults';
import type { Profile, ScheduledSession, SessionLog, Settings, WeightEntry, Workout } from './types';

export function useSettings(): Settings {
  return useLiveQuery(() => getSettings(), [], DEFAULT_SETTINGS);
}

export function useWorkouts(): Workout[] | undefined {
  return useLiveQuery(() => db.workouts.orderBy('updatedAt').reverse().toArray(), []);
}

export function useWorkout(id: string | undefined): Workout | undefined | null {
  return useLiveQuery(async () => (id ? (await db.workouts.get(id)) ?? null : null), [id]);
}

export function useProfiles(): Profile[] | undefined {
  return useLiveQuery(() => db.profiles.orderBy('createdAt').toArray(), []);
}

/** Profil en cours (celui des réglages, sinon le premier). */
export function useCurrentProfile(): Profile | undefined {
  return useLiveQuery(async () => {
    const s = await getSettings();
    return (s.profileId ? await db.profiles.get(s.profileId) : undefined) ?? (await db.profiles.orderBy('createdAt').first());
  }, []);
}

/** Planifications du profil en cours. */
export function useSchedules(): ScheduledSession[] | undefined {
  const p = useCurrentProfile();
  return useLiveQuery(async () => (p ? await db.schedules.where('profileId').equals(p.id).toArray() : undefined), [p?.id]);
}

/** Toutes les planifications, tous profils confondus (rappels). */
export function useAllSchedules(): ScheduledSession[] | undefined {
  return useLiveQuery(() => db.schedules.toArray(), []);
}

/** Historique du profil en cours, du plus récent au plus ancien. */
export function useLogs(): SessionLog[] | undefined {
  const p = useCurrentProfile();
  return useLiveQuery(
    async () => (p ? await db.logs.orderBy('startedAt').reverse().filter((l) => l.profileId === p.id).toArray() : undefined),
    [p?.id],
  );
}

export function useLog(id: string | undefined): SessionLog | undefined | null {
  return useLiveQuery(async () => (id ? (await db.logs.get(id)) ?? null : null), [id]);
}

/** Pesées d'un profil, de la plus ancienne à la plus récente. */
export function useWeights(profileId: string | undefined): WeightEntry[] | undefined {
  return useLiveQuery(async () => (profileId ? await db.weights.where('profileId').equals(profileId).sortBy('date') : undefined), [profileId]);
}
