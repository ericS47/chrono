import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { ChronoDB, currentProfileId, deleteProfile, deleteWorkout, ensureProfile, exportBackup, getSettings, importBackup, pruneHistory, saveSettings, saveWorkout } from './db';
import { newWorkout } from './defaults';
import type { SessionLog } from './types';

const log = (id: string, startedAt: number): SessionLog => ({
  id, workoutId: null, workoutName: 'x', snapshot: null, startedAt, endedAt: startedAt, durationSec: 60, results: [], manual: true,
});

describe('stockage local', () => {
  it('réglages par défaut puis sauvegardés', async () => {
    const d = new ChronoDB('t1');
    const s = await getSettings(d);
    expect(s.prepSeconds).toBe(10);
    await saveSettings({ ...s, prepSeconds: 30 }, d);
    expect((await getSettings(d)).prepSeconds).toBe(30);
  });

  it('supprimer une séance supprime ses planifications', async () => {
    const d = new ChronoDB('t2');
    const w = newWorkout();
    await saveWorkout(w, d);
    await d.schedules.put({ id: 's', workoutId: w.id, date: '2026-10-21', time: '18:00', weekdays: [], reminderMinutes: null, status: {}, createdAt: 0 });
    await deleteWorkout(w.id, d);
    expect(await d.workouts.count()).toBe(0);
    expect(await d.schedules.count()).toBe(0);
  });

  it('nettoie l’historique ancien', async () => {
    const d = new ChronoDB('t3');
    const now = new Date(2026, 9, 21).getTime();
    await d.logs.bulkPut([log('old', new Date(2026, 0, 1).getTime()), log('new', new Date(2026, 9, 1).getTime())]);
    expect(await pruneHistory(6, now, d)).toBe(1);
    expect((await d.logs.toArray()).map((l) => l.id)).toEqual(['new']);
    expect(await pruneHistory(0, now, d)).toBe(0);
  });

  it('export puis import (remplacement et fusion)', async () => {
    const a = new ChronoDB('t4');
    await saveWorkout(newWorkout('A'), a);
    await a.logs.put(log('l1', 1));
    const backup = JSON.parse(JSON.stringify(await exportBackup(a)));
    const b = new ChronoDB('t5');
    await saveWorkout(newWorkout('B'), b);
    await importBackup(backup, false, b);
    expect(await b.workouts.count()).toBe(2);
    await importBackup(backup, true, b);
    expect((await b.workouts.toArray()).map((w) => w.name)).toEqual(['A']);
    await expect(importBackup({ foo: 1 }, true, b)).rejects.toThrow();
  });

  it('profil par défaut et rattachement des anciennes données', async () => {
    const d = new ChronoDB('t-prof1');
    await d.logs.put(log('l1', 1));
    await d.schedules.put({ id: 's', workoutId: 'w', date: '2026-10-21', time: '18:00', weekdays: [], reminderMinutes: null, status: {}, createdAt: 0 });
    const id = await ensureProfile(d);
    expect((await d.profiles.toArray()).map((p) => p.name)).toEqual(['Moi']);
    expect((await getSettings(d)).profileId).toBe(id);
    expect((await d.logs.get('l1'))?.profileId).toBe(id);
    expect((await d.schedules.get('s'))?.profileId).toBe(id);
    expect(await ensureProfile(d)).toBe(id);
    expect(await d.profiles.count()).toBe(1);
    expect(await currentProfileId(d)).toBe(id);
  });

  it('supprimer un profil efface ses données, jamais le dernier', async () => {
    const d = new ChronoDB('t-prof2');
    const a = await ensureProfile(d);
    await d.profiles.put({ id: 'b', name: 'Léa', createdAt: Date.now() + 1 });
    await saveSettings({ ...(await getSettings(d)), profileId: 'b' }, d);
    await d.logs.bulkPut([{ ...log('la', 1), profileId: a }, { ...log('lb', 2), profileId: 'b' }]);
    await d.weights.put({ id: 'w', profileId: 'b', date: '2026-12-01', kg: 60 });
    expect(await deleteProfile('b', d)).toBe(true);
    expect((await d.logs.toArray()).map((l) => l.id)).toEqual(['la']);
    expect(await d.weights.count()).toBe(0);
    expect((await getSettings(d)).profileId).toBe(a);
    expect(await deleteProfile(a, d)).toBe(false);
  });

  it('la sauvegarde contient profils et pesées', async () => {
    const a = new ChronoDB('t-prof3');
    const id = await ensureProfile(a);
    await a.weights.put({ id: 'w', profileId: id, date: '2026-12-01', kg: 70 });
    const b = new ChronoDB('t-prof4');
    await importBackup(JSON.parse(JSON.stringify(await exportBackup(a))), true, b);
    expect((await b.profiles.toArray()).map((p) => p.id)).toEqual([id]);
    expect((await b.weights.toArray()).map((w) => w.kg)).toEqual([70]);
    expect((await getSettings(b)).profileId).toBe(id);
  });
});
