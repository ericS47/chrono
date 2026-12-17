// Décide si une séance enregistrée (app fermée) doit être reprise à la réouverture. Pur.

import * as T from './timer';

/** Séance commencée (en cours ou en pause) : abandonnée au-delà de 12 h. */
export const UNFINISHED_MAX_AGE = 12 * 3600_000;
/** Séance terminée mais pas encore validée : gardée 7 jours pour pouvoir l'enregistrer. */
export const FINISHED_MAX_AGE = 7 * 24 * 3600_000;

/**
 * `run` est déjà exprimé dans l'horloge de la nouvelle ouverture, `ageMs` est le temps
 * réel écoulé depuis la sauvegarde. Une séance qui tournait encore et s'est terminée
 * pendant la fermeture compte comme terminée.
 */
export function keepSavedRun(run: T.RunState, ageMs: number, now: number): boolean {
  if (ageMs > FINISHED_MAX_AGE) return false;
  if (run.status === 'finished') return true;
  if (run.status === 'running' && T.tick(run, now).state.status === 'finished') return true;
  return ageMs <= UNFINISHED_MAX_AGE;
}
