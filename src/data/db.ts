// Stockage local (IndexedDB via Dexie). Rien ne quitte le téléphone.

import Dexie, { type Table } from 'dexie';
import type { Profile, ScheduledSession, SessionLog, Settings, WeightEntry, Workout } from './types';
import { uid } from '../lib/format';
import { DEFAULT_SETTINGS, normalizeSettings } from './defaults';

export class ChronoDB extends Dexie {
  workouts!: Table<Workout, string>;
  schedules!: Table<ScheduledSession, string>;
  logs!: Table<SessionLog, string>;
  settings!: Table<Settings, string>;
  profiles!: Table<Profile, string>;
  weights!: Table<WeightEntry, string>;

  constructor(name = 'chrono') {
    super(name);
    this.version(1).stores({
      workouts: 'id, name, favorite, updatedAt',
      schedules: 'id, workoutId, date',
      logs: 'id, workoutId, startedAt',
      settings: 'id',
    });
    this.version(2).stores({
      schedules: 'id, workoutId, date, profileId',
      logs: 'id, workoutId, startedAt, profileId',
      profiles: 'id, createdAt',
      weights: 'id, profileId, date',
    });
  }
}

export const db = new ChronoDB();

export async function getSettings(d: ChronoDB = db): Promise<Settings> {
  return normalizeSettings(await d.settings.get('settings'));
}

export async function saveSettings(s: Settings, d: ChronoDB = db): Promise<void> {
  await d.settings.put({ ...s, id: 'settings' });
}

/**
 * Garantit au moins un profil (« Moi » par défaut) et rattache au premier profil
 * l'historique et les planifications sans profil (données d'avant les profils, imports).
 * Retourne l'identifiant du profil en cours. Idempotent.
 */
export async function ensureProfile(d: ChronoDB = db): Promise<string> {
  return d.transaction('rw', [d.profiles, d.settings, d.logs, d.schedules], async () => {
    let profiles = await d.profiles.orderBy('createdAt').toArray();
    if (!profiles.length) {
      const p: Profile = { id: uid(), name: 'Moi', createdAt: Date.now() };
      await d.profiles.put(p);
      profiles = [p];
    }
    const s = await getSettings(d);
    const current = profiles.find((p) => p.id === s.profileId) ?? profiles[0];
    if (s.profileId !== current.id) await saveSettings({ ...s, profileId: current.id }, d);
    const first = profiles[0].id;
    await d.logs.filter((l) => !l.profileId).modify({ profileId: first });
    await d.schedules.filter((x) => !x.profileId).modify({ profileId: first });
    return current.id;
  });
}

/** Profil en cours (créé au besoin). */
export async function currentProfileId(d: ChronoDB = db): Promise<string> {
  const s = await getSettings(d);
  if (s.profileId && (await d.profiles.get(s.profileId))) return s.profileId;
  return ensureProfile(d);
}

export async function switchProfile(id: string, d: ChronoDB = db): Promise<void> {
  await saveSettings({ ...(await getSettings(d)), profileId: id }, d);
}

/** Supprime un profil avec son historique, ses planifications et ses pesées (jamais le dernier). */
export async function deleteProfile(id: string, d: ChronoDB = db): Promise<boolean> {
  if ((await d.profiles.count()) <= 1) return false;
  await d.transaction('rw', [d.profiles, d.settings, d.logs, d.schedules, d.weights], async () => {
    await d.profiles.delete(id);
    await d.logs.where('profileId').equals(id).delete();
    await d.schedules.where('profileId').equals(id).delete();
    await d.weights.where('profileId').equals(id).delete();
    const s = await getSettings(d);
    if (s.profileId === id) {
      const next = await d.profiles.orderBy('createdAt').first();
      await saveSettings({ ...s, profileId: next?.id }, d);
    }
  });
  return true;
}

export async function saveWorkout(w: Workout, d: ChronoDB = db): Promise<void> {
  await d.workouts.put({ ...w, updatedAt: Date.now() });
}

/** Supprime une séance et ses planifications (l'historique garde sa copie). */
export async function deleteWorkout(id: string, d: ChronoDB = db): Promise<void> {
  await d.transaction('rw', d.workouts, d.schedules, async () => {
    await d.workouts.delete(id);
    await d.schedules.where('workoutId').equals(id).delete();
  });
}

/** Supprime l'historique plus vieux que `months` mois. Retourne le nombre supprimé. */
export async function pruneHistory(months: number, now = Date.now(), d: ChronoDB = db): Promise<number> {
  if (months <= 0) return 0;
  const limit = new Date(now);
  limit.setMonth(limit.getMonth() - months);
  return d.logs.where('startedAt').below(limit.getTime()).delete();
}

export interface Backup {
  app: 'chrono';
  version: 1;
  exportedAt: string;
  workouts: Workout[];
  schedules: ScheduledSession[];
  logs: SessionLog[];
  settings: Settings;
  profiles?: Profile[];
  weights?: WeightEntry[];
}

export async function exportBackup(d: ChronoDB = db): Promise<Backup> {
  return {
    app: 'chrono',
    version: 1,
    exportedAt: new Date().toISOString(),
    workouts: await d.workouts.toArray(),
    schedules: await d.schedules.toArray(),
    logs: await d.logs.toArray(),
    settings: await getSettings(d),
    profiles: await d.profiles.toArray(),
    weights: await d.weights.toArray(),
  };
}

/** Importe une sauvegarde. `replace` vide d'abord les données existantes, sinon fusionne. */
export async function importBackup(data: unknown, replace: boolean, d: ChronoDB = db): Promise<{ workouts: number; logs: number }> {
  const b = data as Partial<Backup>;
  if (!b || b.app !== 'chrono' || !Array.isArray(b.workouts)) throw new Error('Ce fichier n’est pas une sauvegarde Pulse.');
  await d.transaction('rw', [d.workouts, d.schedules, d.logs, d.settings, d.profiles, d.weights], async () => {
    if (replace) {
      await Promise.all([d.workouts.clear(), d.schedules.clear(), d.logs.clear(), d.profiles.clear(), d.weights.clear()]);
    }
    await d.profiles.bulkPut(b.profiles ?? []);
    await d.weights.bulkPut(b.weights ?? []);
    await d.workouts.bulkPut(b.workouts ?? []);
    await d.schedules.bulkPut(b.schedules ?? []);
    await d.logs.bulkPut(b.logs ?? []);
    if (b.settings) {
      // En fusion, on garde le profil en cours de ce téléphone.
      const keep = replace ? b.settings.profileId : (await getSettings(d)).profileId;
      await d.settings.put({ ...normalizeSettings(b.settings), profileId: keep });
    }
  });
  await ensureProfile(d);
  return { workouts: b.workouts.length, logs: (b.logs ?? []).length };
}

export { DEFAULT_SETTINGS };
