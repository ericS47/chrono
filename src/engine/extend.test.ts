import { describe, expect, it } from 'vitest';
import { buildPhases } from './phases';
import { defaultBlock } from '../data/defaults';
import { canRepeat, repeatOnce } from './extend';
import type { TimelineItem } from '../data/types';

const e = (id: string, d = 30): TimelineItem => ({ id, type: 'effort', duration: d });
const r = (id: string, d = 15): TimelineItem => ({ id, type: 'rest', duration: d });
const build = (timeline: TimelineItem[]) =>
  buildPhases({ blocks: [{ ...defaultBlock('custom'), params: { timeline } }] }, 0);
const show = (ph: ReturnType<typeof build>) => ph.map((p) =>
  `${p.kind === 'work' ? 'E' : 'R'}${p.duration}${p.sets ? ` s${p.set}/${p.sets}` : ''}${p.rounds ? ` b${p.round}/${p.rounds}` : ''}${p.steps ? ` ${p.step}/${p.steps}` : ''}`);

describe('ajout en cours de séance : une série ou un bloc de plus', () => {
  it('série de 3 (effort + repos) : une répétition de plus, avec son repos, à la fin de la série', () => {
    const ph = build([{ id: 's', type: 'series', reps: 3, between: 0, children: [e('a') as never, r('b') as never] }, e('z', 60)]);
    expect(show(ph)).toEqual(['E30 s1/3 1/4', 'R15 s1/3 1/4', 'E30 s2/3 2/4', 'R15 s2/3 2/4', 'E30 s3/3 3/4', 'E60 4/4']);
    expect(canRepeat(ph, 2)).toEqual({ series: true, group: false });
    expect(canRepeat(ph, 5)).toEqual({ series: false, group: false });
    const out = repeatOnce(ph, 2, 'series')!;
    expect(out.at).toBe(5);
    expect(out.count).toBe(2);
    expect(show(out.phases)).toEqual([
      'E30 s1/4 1/5', 'R15 s1/4 1/5', 'E30 s2/4 2/5', 'R15 s2/4 2/5', 'E30 s3/4 3/5', 'R15 s3/4 3/5', 'E30 s4/4 4/5', 'E60 5/5',
    ]);
  });

  it('récupération « entre deux répétitions » reprise', () => {
    const ph = build([{ id: 's', type: 'series', reps: 2, between: 20, children: [e('a') as never] }]);
    const out = repeatOnce(ph, 0, 'series')!;
    expect(out.phases.map((p) => `${p.label} ${p.duration} ${p.set}/${p.sets}`)).toEqual([
      'Effort 30 1/3', 'Récupération 20 1/3', 'Effort 30 2/3', 'Récupération 20 2/3', 'Effort 30 3/3',
    ]);
  });

  it('bloc de travail répété : un passage de plus (Bloc 3/3)', () => {
    const ph = build([{ id: 'g', type: 'group', name: 'Haut', reps: 2, between: 0, children: [e('a') as never, r('b') as never] }]);
    expect(show(ph)).toEqual(['E30 b1/2 1/2', 'R15 b1/2 1/2', 'E30 b2/2 2/2']);
    expect(canRepeat(ph, 0)).toEqual({ series: false, group: true });
    const out = repeatOnce(ph, 0, 'group')!;
    expect(show(out.phases)).toEqual(['E30 b1/3 1/3', 'R15 b1/3 1/3', 'E30 b2/3 2/3', 'R15 b2/3 2/3', 'E30 b3/3 3/3']);
  });

  it('bloc avec une série dedans : la série ou le bloc entier', () => {
    const ph = build([
      { id: 'g', type: 'group', name: 'Jambes', reps: 2, between: 0, children: [{ id: 's', type: 'series', reps: 2, between: 0, children: [e('a') as never, r('b') as never] }, e('c', 40) as never, r('d', 60) as never] },
    ]);
    expect(canRepeat(ph, 0)).toEqual({ series: true, group: true });
    const series = repeatOnce(ph, 0, 'series')!;
    expect(series.phases.slice(0, 7).map((p) => `${p.kind}${p.duration} s${p.set}/${p.sets}`)).toEqual([
      'work30 s1/3', 'rest15 s1/3', 'work30 s2/3', 'rest15 s2/3', 'work30 s3/3', 'work40 sundefined/undefined', 'rest60 sundefined/undefined',
    ]);
    // Second passage du bloc non touché.
    expect(series.phases[7].sets).toBe(2);
    const group = repeatOnce(ph, 0, 'group')!;
    expect(group.phases.filter((p) => p.kind === 'work').length).toBe(3 * 3);
    expect(group.phases.at(-1)!.round).toBe(3);
    expect(group.phases.every((p) => p.rounds === 3)).toBe(true);
  });

  it('série d’une seule répétition : devient 2 sur 2 ; hors série et hors bloc : rien', () => {
    const ph = build([{ id: 's', type: 'series', reps: 1, between: 0, children: [e('a') as never] }, e('z')]);
    const out = repeatOnce(ph, 0, 'series')!;
    expect(show(out.phases)).toEqual(['E30 s1/2 1/3', 'E30 s2/2 2/3', 'E30 3/3']);
    expect(repeatOnce(ph, 1, 'series')).toBeNull();
    expect(repeatOnce(ph, 0, 'group')).toBeNull();
  });
});
