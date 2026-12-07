import { describe, expect, it } from 'vitest';
import { ageFrom, birthYearFromAge, bmi, bmiCategory, latestWeight, weeklySummary } from './stats';
import type { ScheduledSession, SessionLog } from './types';

const log = (d: Date, durationSec = 600): SessionLog => ({
  id: String(d.getTime()), workoutId: 'w', workoutName: 'x', snapshot: null, startedAt: d.getTime(), endedAt: d.getTime(), durationSec, results: [], manual: false,
});
const sched = (o: Partial<ScheduledSession>): ScheduledSession => ({
  id: 'a', workoutId: 'w', date: '2026-11-30', time: '18:30', weekdays: [], reminderMinutes: null, status: {}, createdAt: 0, ...o,
});

describe('tableau de bord', () => {
  const now = new Date(2026, 11, 9, 12); // mercredi 9 décembre 2026

  it('séances et durée par semaine, la semaine en cours en dernier', () => {
    const logs = [log(new Date(2026, 11, 7, 18), 1200), log(new Date(2026, 11, 8, 7), 600), log(new Date(2026, 11, 6, 20), 300)];
    const w = weeklySummary(logs, [], now, 3);
    expect(w.map((x) => x.weekStart)).toEqual(['2026-11-23', '2026-11-30', '2026-12-07']);
    expect(w.map((x) => x.done)).toEqual([0, 1, 2]);
    expect(w[2].durationSec).toBe(1800);
  });

  it('prévu contre fait', () => {
    const r = sched({ weekdays: [1, 3, 5], status: { '2026-12-07': 'done', '2026-12-09': 'skipped' } });
    const w = weeklySummary([], [r], now, 2);
    expect(w[0]).toMatchObject({ planned: 3, plannedDone: 0 }); // à partir du lundi 30 nov.
    expect(w[1]).toMatchObject({ planned: 3, plannedDone: 1 });
  });

  it('IMC et catégorie', () => {
    expect(bmi(70, 175)).toBe(22.9);
    expect(bmi(undefined, 175)).toBeNull();
    expect(bmi(70, 0)).toBeNull();
    expect(bmiCategory(17)).toBe('Insuffisance pondérale');
    expect(bmiCategory(22.9)).toBe('Corpulence normale');
    expect(bmiCategory(27)).toBe('Surpoids');
    expect(bmiCategory(31)).toBe('Obésité');
  });

  it('âge stocké en année de naissance', () => {
    expect(birthYearFromAge(40, now)).toBe(1986);
    expect(ageFrom(1986, new Date(2028, 0, 1))).toBe(42);
    expect(ageFrom(undefined, now)).toBeNull();
  });

  it('dernière pesée', () => {
    expect(latestWeight([{ id: 'b', profileId: 'p', date: '2026-12-01', kg: 71 }, { id: 'a', profileId: 'p', date: '2026-11-01', kg: 72 }])?.kg).toBe(71);
    expect(latestWeight([])).toBeUndefined();
  });
});
