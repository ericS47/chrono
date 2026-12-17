import { describe, expect, it } from 'vitest';
import { buildPhases } from './phases';
import { defaultBlock } from '../data/defaults';
import * as T from './timer';
import { keepSavedRun } from './resume';

const H = 3600_000;
const run = () => T.start(T.createRun(buildPhases({ blocks: [{ ...defaultBlock('tabata'), params: { work: 20, rest: 10, rounds: 2 } }] }, 10)), 0);

describe('reprise d’une séance après fermeture de l’app', () => {
  it('séance terminée non validée : gardée 7 jours, même le lendemain', () => {
    const done = T.stop(run(), 60_000);
    expect(keepSavedRun(done, 20 * H, 20 * H)).toBe(true);
    expect(keepSavedRun(done, 6 * 24 * H, 6 * 24 * H)).toBe(true);
    expect(keepSavedRun(done, 8 * 24 * H, 8 * 24 * H)).toBe(false);
  });

  it('séance en pause : abandonnée après 12 h', () => {
    const p = T.pause(run(), 15_000);
    expect(keepSavedRun(p, 2 * H, 2 * H)).toBe(true);
    expect(keepSavedRun(p, 13 * H, 13 * H)).toBe(false);
  });

  it('séance qui tournait et s’est finie pendant la fermeture : gardée', () => {
    expect(keepSavedRun(run(), 20 * H, 20 * H)).toBe(true);
  });
});
