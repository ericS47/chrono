import { describe, expect, it } from 'vitest';
import { computeCues, entryEvent, entrySpeech } from './cues';
import { buildPhases } from './phases';
import { defaultBlock, DEFAULT_SOUND } from '../data/defaults';
import type { SoundSettings } from '../data/types';

const phases = buildPhases({ blocks: [{ ...defaultBlock('tabata'), params: { work: 20, rest: 10, rounds: 2 } }] }, 10);
const quiet: SoundSettings = { ...DEFAULT_SOUND, voice: false };

describe('signaux programmés', () => {
  it('événement d’entrée selon la phase', () => {
    expect(entryEvent(phases, 0)).toBeNull();
    expect(entryEvent(phases, 1)).toBe('start');
    expect(entryEvent(phases, 2)).toBe('workEnd');
    expect(entryEvent(phases, 3)).toBe('restEnd');
  });

  it('programme toute la suite : décomptes, changements de phase et fin', () => {
    const cues = computeCues(phases, 0, 0, quiet);
    const at = (e: string) => cues.filter((c) => c.event === e).map((c) => c.at);
    expect(at('countdown')).toEqual([7, 8, 9, 27, 28, 29, 37, 38, 39, 57, 58, 59]);
    expect(at('start')).toEqual([10]);
    expect(at('workEnd')).toEqual([30]);
    expect(at('restEnd')).toEqual([40]);
    expect(at('finish')).toEqual([60]);
  });

  it('tient compte du temps déjà écoulé et ignore le passé', () => {
    const cues = computeCues(phases, 1, 18.5, quiet);
    expect(cues[0]).toEqual({ at: 0.5, event: 'countdown' });
    expect(cues.every((c) => c.at >= 0)).toBe(true);
  });

  it('respecte les réglages : silencieux, signal coupé, nombre de bips', () => {
    expect(computeCues(phases, 0, 0, { ...quiet, silent: true })).toEqual([]);
    const noCount = computeCues(phases, 0, 0, { ...quiet, events: { ...quiet.events, countdown: { enabled: false, sound: 'bip' } } });
    expect(noCount.some((c) => c.event === 'countdown')).toBe(false);
    const five = computeCues(phases, 1, 0, { ...quiet, countdownBeeps: 5 });
    expect(five.filter((c) => c.event === 'countdown' && c.at < 20).map((c) => c.at)).toEqual([15, 16, 17, 18, 19]);
  });

  it('annonces vocales : phase, tour, mi-temps', () => {
    const long = buildPhases({ blocks: [{ ...defaultBlock('emom'), params: { interval: 60, rounds: 2 } }] }, 0);
    const cues = computeCues(long, 0, 0, DEFAULT_SOUND, true);
    const says = cues.filter((c) => c.say).map((c) => c.say);
    expect(says).toContain('Minute 1. Tour 1 sur 2');
    expect(says).toContain('Mi-temps');
    expect(says).toContain('30 secondes');
    expect(says.at(-1)).toBe('Séance terminée');
  });

  it('s’arrête à la première phase ouverte', () => {
    const ph = buildPhases({ blocks: [defaultBlock('countdown'), defaultBlock('stopwatch'), defaultBlock('countdown')] }, 0);
    const cues = computeCues(ph, 0, 0, quiet);
    expect(Math.max(...cues.map((c) => c.at))).toBe(300);
  });

  it('mi-temps au milieu des efforts et des repos d’au moins 20 s, jamais en préparation', () => {
    const ph = buildPhases({ blocks: [{ ...defaultBlock('interval'), params: { work: 40, rest: 20, rounds: 2 } }] }, 10);
    // prép 10 | effort 40 | repos 20 | effort 40
    const half = computeCues(ph, 0, 0, quiet).filter((c) => c.event === 'halfway').map((c) => c.at);
    expect(half).toEqual([30, 60, 90]);
    const short = buildPhases({ blocks: [{ ...defaultBlock('tabata'), params: { work: 15, rest: 10, rounds: 2 } }] }, 0);
    expect(computeCues(short, 0, 0, quiet).some((c) => c.event === 'halfway')).toBe(false);
    const off = { ...quiet, events: { ...quiet.events, halfway: { enabled: false, sound: 'cloche' as const } } };
    expect(computeCues(ph, 0, 0, off).some((c) => c.event === 'halfway')).toBe(false);
  });

  it('créateur : « On change » quand un effort suit directement un autre effort', () => {
    const ph = buildPhases({ blocks: [{ ...defaultBlock('custom'), params: { timeline: [
      { id: 'a', type: 'effort', duration: 30 }, { id: 'b', type: 'effort', duration: 30, note: 'Squats' },
      { id: 'c', type: 'rest', duration: 15 }, { id: 'd', type: 'effort', duration: 30 },
    ] } }] }, 10);
    const says = computeCues(ph, 0, 0, DEFAULT_SOUND, true).filter((c) => c.say && !/^\d|secondes|un$|deux$|trois$/.test(c.say)).map((c) => c.say);
    expect(says).toEqual(['Préparation', 'Go', 'Mi-temps', 'On change. Squats', 'Mi-temps', 'Repos', 'Go', 'Mi-temps', 'Séance terminée']);
  });

  it('créateur : la série en cours est annoncée, le bloc seulement au début de chaque passage', () => {
    const ph = buildPhases({ blocks: [{ ...defaultBlock('custom'), params: { timeline: [
      { id: 'g', type: 'group', name: 'Haut', reps: 2, between: 0, children: [
        { id: 's', type: 'series', reps: 2, between: 0, children: [
          { id: 'a', type: 'effort', duration: 20, note: 'Pompes' }, { id: 'b', type: 'effort', duration: 20, note: 'Dips' },
          { id: 'r', type: 'rest', duration: 10 },
        ] },
      ] },
    ] } }] }, 0);
    const says = ph.map((_, i) => entrySpeech(ph, i, DEFAULT_SOUND)).filter((_x, i) => ph[i].kind === 'work');
    expect(says).toEqual([
      'Pompes. Tour 1 sur 2. Série 1 sur 2', 'On change. Dips',
      'Pompes. Série 2 sur 2', 'On change. Dips',
      'On change. Pompes. Tour 2 sur 2. Série 1 sur 2', 'On change. Dips',
      'Pompes. Série 2 sur 2', 'On change. Dips',
    ]);
  });

  it('hors créateur, le tour reste annoncé à chaque effort', () => {
    expect(entrySpeech(phases, 1, DEFAULT_SOUND)).toMatch(/Tour 1 sur 2$/);
    expect(entrySpeech(phases, 3, DEFAULT_SOUND)).toMatch(/Tour 2 sur 2$/);
  });

  const workSays = (ph: ReturnType<typeof buildPhases>) =>
    ph.map((_, i) => entrySpeech(ph, i, DEFAULT_SOUND)).filter((_x, i) => ph[i].kind === 'work');

  it('Tabata en séries : la série au début de chaque série, le tour à chaque effort', () => {
    const ph = buildPhases({ blocks: [{ ...defaultBlock('tabata'), params: { work: 20, rest: 10, rounds: 3, sets: 2, setRest: 60 } }] }, 0);
    expect(workSays(ph)).toEqual([
      'Go. Série 1 sur 2. Tour 1 sur 3', 'Go. Tour 2 sur 3', 'Go. Tour 3 sur 3',
      'Go. Série 2 sur 2. Tour 1 sur 3', 'Go. Tour 2 sur 3', 'Go. Tour 3 sur 3',
    ]);
  });

  it('Intervalles en séries : même règle', () => {
    const ph = buildPhases({ blocks: [{ ...defaultBlock('interval'), params: { work: 40, rest: 20, rounds: 2, sets: 2, setRest: 60 } }] }, 0);
    expect(workSays(ph)).toEqual(['Go. Série 1 sur 2. Tour 1 sur 2', 'Go. Tour 2 sur 2', 'Go. Série 2 sur 2. Tour 1 sur 2', 'Go. Tour 2 sur 2']);
  });

  it('Personnalisé et Course répétés : le passage seulement au premier effort du passage', () => {
    const custom = buildPhases({ blocks: [{ ...defaultBlock('custom'), params: { repeats: 2, steps: [
      { name: 'Squats', duration: 30, kind: 'work' }, { name: 'Pompes', duration: 30, kind: 'work' }, { name: 'Repos', duration: 15, kind: 'rest' },
    ] } }] }, 0);
    expect(workSays(custom)).toEqual(['Squats. Tour 1 sur 2', 'On change. Pompes', 'Squats. Tour 2 sur 2', 'On change. Pompes']);
    const run = buildPhases({ blocks: [{ ...defaultBlock('run'), params: { repeats: 2, segments: [
      { name: 'Rapide', duration: 60, kind: 'work' }, { name: 'Lent', duration: 60, kind: 'work' }, { name: 'Récup', duration: 30, kind: 'rest' },
    ] } }] }, 0);
    expect(workSays(run)).toEqual(['Rapide. Tour 1 sur 2', 'Lent', 'Rapide. Tour 2 sur 2', 'Lent']);
  });

  it('EMOM et Musculation : le tour ou la série est dit à chaque effort', () => {
    const emom = buildPhases({ blocks: [{ ...defaultBlock('emom'), params: { interval: 60, rounds: 3 } }] }, 0);
    expect(workSays(emom).map((x) => x?.replace(/^.*\. /, ''))).toEqual(['Tour 1 sur 3', 'Tour 2 sur 3', 'Tour 3 sur 3']);
    const muscu = buildPhases({ blocks: [{ ...defaultBlock('strength'), params: { lifts: [
      { name: 'Squat', sets: 2, reps: '8', rest: 60 }, { name: 'Développé', sets: 2, reps: '8', rest: 60 },
    ] } }] }, 0);
    expect(workSays(muscu)).toEqual(['Squat. Série 1 sur 2', 'Squat. Série 2 sur 2', 'Développé. Série 1 sur 2', 'Développé. Série 2 sur 2']);
  });

  it('mi-temps au repos : le bip seul, sans la voix', () => {
    const ph = buildPhases({ blocks: [{ ...defaultBlock('custom'), params: { timeline: [
      { id: 'a', type: 'effort', duration: 40 }, { id: 'b', type: 'rest', duration: 30 }, { id: 'c', type: 'effort', duration: 40 },
    ] } }] }, 0);
    const cues = computeCues(ph, 0, 0, DEFAULT_SOUND, true);
    const half = cues.filter((c) => c.event === 'halfway');
    expect(half.map((c) => c.at)).toEqual([20, 55, 90]);
    expect(half.map((c) => c.say)).toEqual(['Mi-temps', undefined, 'Mi-temps']);
  });
});

