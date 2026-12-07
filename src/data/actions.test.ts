import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { changeWorkout, postpone } from './actions';
import type { ScheduledSession } from './types';

const s = (o: Partial<ScheduledSession>): ScheduledSession => ({
  id: 'a', workoutId: 'w1', date: '2026-12-07', time: '18:30', weekdays: [], reminderMinutes: 15, status: {}, createdAt: 0, profileId: 'p1', ...o,
});

describe('actions de planning', () => {
  beforeEach(async () => { await db.schedules.clear(); });

  it('changer la séance d’une séance unique la modifie', async () => {
    await db.schedules.put(s({}));
    await changeWorkout(s({}), '2026-12-07', 'w2');
    const all = await db.schedules.toArray();
    expect(all).toHaveLength(1);
    expect(all[0].workoutId).toBe('w2');
  });

  it('changer la séance d’une récurrence ne touche que cette date', async () => {
    const r = s({ weekdays: [1] });
    await db.schedules.put(r);
    await changeWorkout(r, '2026-12-14', 'w2');
    const orig = await db.schedules.get('a');
    expect(orig?.workoutId).toBe('w1');
    expect(orig?.status['2026-12-14']).toBe('skipped');
    const one = (await db.schedules.toArray()).find((x) => x.id !== 'a');
    expect(one).toMatchObject({ workoutId: 'w2', date: '2026-12-14', time: '18:30', weekdays: [], profileId: 'p1' });
  });

  it('décaler garde le profil', async () => {
    const r = s({ weekdays: [1] });
    await db.schedules.put(r);
    await postpone(r, '2026-12-14');
    const one = (await db.schedules.toArray()).find((x) => x.id !== 'a');
    expect(one).toMatchObject({ date: '2026-12-15', profileId: 'p1' });
  });
});
