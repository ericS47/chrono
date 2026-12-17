// Séance en cours : relie le moteur pur (timer.ts) au son, à la vibration
// et à l'interface. Un seul chrono tourne à la fois.

import { useSyncExternalStore } from 'react';
import type { SoundSettings, Workout } from '../data/types';
import { audio } from '../audio/audio';
import { computeCues } from './cues';
import { buildPhases, type Phase } from './phases';
import * as T from './timer';
import { keepSavedRun } from './resume';
import { repeatOnce, type RepeatKind } from './extend';
import { setMediaSession, vibrate } from '../lib/platform';

export interface Session {
  workout: Workout;
  phases: Phase[];
  run: T.RunState;
  sound: SoundSettings;
  vibration: boolean;
  /** Séance lancée depuis le chrono rapide (pas encore dans la bibliothèque). */
  quick: boolean;
  scheduledId?: string;
  scheduledDate?: string;
  /** Son coupé depuis l'écran du chrono. */
  muted: boolean;
}

let current: Session | null = null;
let timer: number | null = null;
const listeners = new Set<() => void>();
let onFinish: (() => void) | null = null;

const emit = () => listeners.forEach((l) => l());
const now = () => performance.now();

// ---------- Sauvegarde de la séance en cours ----------
// Le téléphone peut fermer l'app en arrière-plan : la séance est enregistrée à chaque
// changement, avec l'heure réelle, pour être reprise au même point à la réouverture.

const SAVE_KEY = 'chrono.session';

interface Saved {
  session: Session;
  perf: number;
  wall: number;
}

function save(s: Session | null): void {
  try {
    if (!s || s.run.status === 'idle') localStorage.removeItem(SAVE_KEY);
    else localStorage.setItem(SAVE_KEY, JSON.stringify({ session: s, perf: now(), wall: Date.now() } satisfies Saved));
  } catch {
    /* stockage indisponible : la séance reste en mémoire seulement */
  }
}

function load(): Session | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Saved;
    if (!saved.session?.run) {
      localStorage.removeItem(SAVE_KEY);
      return null;
    }
    // Même instant réel, exprimé dans l'horloge de cette nouvelle ouverture.
    const age = Date.now() - saved.wall;
    const delta = now() - age - saved.perf;
    const run = T.shiftRun(saved.session.run, delta);
    if (!keepSavedRun(run, age, now())) {
      localStorage.removeItem(SAVE_KEY);
      return null;
    }
    return { ...saved.session, run };
  } catch {
    return null;
  }
}

function set(s: Session | null): void {
  current = s;
  save(s);
  emit();
}

export function getSession(): Session | null {
  return current;
}

export function useSession(): Session | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => null,
  );
}

export function setFinishHandler(fn: (() => void) | null): void {
  onFinish = fn;
}

function effectiveSound(s: Session): SoundSettings {
  return s.muted ? { ...s.sound, silent: true } : s.sound;
}

function reschedule(s: Session, includeEntry: boolean): void {
  const r = s.run;
  if (r.status !== 'running') {
    audio.cancel();
    return;
  }
  audio.schedule(computeCues(s.phases, r.index, T.elapsed(r, now()) / 1000, effectiveSound(s), includeEntry), effectiveSound(s));
}

function buzz(s: Session, ph: Phase | undefined): void {
  if (!s.vibration || !ph) return;
  vibrate(ph.kind === 'rest' ? [400] : [180, 90, 180]);
}

function media(s: Session): void {
  const ph = s.phases[s.run.index];
  // Contrôles de l'écran verrouillé : sur iPhone, ils font passer Chrono pour le lecteur
  // de musique et mettent Spotify en pause. Seulement avec le son en arrière-plan.
  if (s.run.status === 'finished' || !ph || !s.sound.background) {
    setMediaSession('', '', null);
    return;
  }
  const where = ph.rounds && ph.round ? `Tour ${ph.round}/${ph.rounds} – ` : '';
  setMediaSession(`${where}${ph.kind === 'rest' ? 'Repos' : ph.label}`, s.workout.name, {
    // Lecture : reprend une séance en pause, ou relance le son si le téléphone l'a coupé
    // (jamais de pause par erreur). Pause : met en pause une séance qui tourne.
    play: () => {
      if (!current) return;
      if (current.run.status === 'paused') toggle();
      else if (current.run.status === 'running') {
        audio.unlock();
        reschedule(current, false);
      }
    },
    pause: () => {
      if (current?.run.status === 'running') toggle();
    },
    next: () => skip(),
  });
}

let lastResync = 0;

function loop(): void {
  if (timer !== null) return;
  timer = window.setInterval(() => {
    if (!current || current.run.status !== 'running') return;
    // Bips en direct décalés ou perdus (audio interrompu par la voix de l'iPhone,
    // un appel…) : on relance l'audio et on les reprogramme depuis le temps réel.
    if (audio.needsResync() && now() - lastResync > 2000) {
      lastResync = now();
      audio.unlock();
      reschedule(current, false);
    }
    const { state, events } = T.tick(current.run, now());
    if (!events.length) return;
    const s = { ...current, run: state };
    set(s);
    handleEvents(s, events);
  }, 200);
}

function stopLoop(): void {
  if (timer !== null) clearInterval(timer);
  timer = null;
}

function handleEvents(s: Session, events: T.EngineEvent[]): void {
  for (const e of events) {
    if (e.type === 'phase') buzz(s, s.phases[e.index]);
    if (e.type === 'finish') {
      if (s.vibration) vibrate([300, 120, 300, 120, 600]);
      finished();
    }
  }
  media(s);
}

function finished(): void {
  stopLoop();
  setMediaSession('', '', null);
  // Laisse le gong de fin se jouer : pas d'annulation audio ici.
  onFinish?.();
}

export interface StartOptions {
  prepSeconds: number;
  sound: SoundSettings;
  vibration: boolean;
  quick?: boolean;
  scheduledId?: string;
  scheduledDate?: string;
}

/** Prépare une séance (sans la démarrer) : l'écran du chrono affiche « Démarrer ». */
export function prepareSession(workout: Workout, o: StartOptions): Session {
  const phases = buildPhases(workout, o.prepSeconds);
  audio.cancel();
  stopLoop();
  const s: Session = {
    workout, phases, run: T.createRun(phases), sound: o.sound, vibration: o.vibration, quick: !!o.quick,
    scheduledId: o.scheduledId, scheduledDate: o.scheduledDate, muted: false,
  };
  set(s);
  return s;
}

function update(fn: (r: T.RunState, t: number) => { state: T.RunState; events: T.EngineEvent[] } | T.RunState, includeEntry: boolean): void {
  if (!current) return;
  const t = now();
  const res = fn(current.run, t);
  const { state, events } = 'phases' in res ? { state: res, events: [] as T.EngineEvent[] } : res;
  const s = { ...current, run: state };
  set(s);
  reschedule(s, includeEntry);
  if (events.length) handleEvents(s, events);
  else media(s);
}

export function begin(): void {
  audio.unlock();
  update((r, t) => T.start(r, t), true);
  loop();
}

export function toggle(): void {
  if (!current) return;
  audio.unlock();
  const st = current.run.status;
  if (st === 'idle') return begin();
  if (st === 'running') update((r, t) => T.pause(r, t), false);
  else if (st === 'paused') {
    update((r, t) => T.resume(r, t), false);
    // Séance restaurée en pause (app rouverte) : la boucle n'a jamais été lancée.
    loop();
  }
}

export function skip(): void {
  audio.unlock();
  const wasIdle = current?.run.status === 'idle';
  update((r, t) => T.next(r, t), true);
  if (wasIdle) loop();
}

export function back(): void {
  update((r, t) => T.prev(r, t), true);
}

export function addRound(delta = 1): void {
  if (!current) return;
  set({ ...current, run: T.addRound(current.run, delta) });
  if (current.vibration && delta > 0) vibrate(40);
}

export function lap(): void {
  if (!current) return;
  set({ ...current, run: T.lap(current.run, now()) });
}

export function setMuted(muted: boolean): void {
  if (!current) return;
  const s = { ...current, muted };
  set(s);
  reschedule(s, false);
}

/** Étape oubliée : un effort ou un repos ajouté juste après l'étape en cours. */
export function insertStep(kind: 'work' | 'rest', duration: number): void {
  if (!current || current.run.status === 'finished') return;
  const cur = current.phases[current.run.index];
  const ph: Phase = {
    kind, label: kind === 'work' ? 'Effort' : 'Repos', duration, countUp: false,
    blockIndex: cur?.blockIndex ?? 0, mode: cur?.mode ?? null, detail: 'Ajouté pendant la séance',
  };
  const run = T.insertPhase(current.run, ph);
  const s = { ...current, phases: run.phases, run };
  set(s);
  reschedule(s, false);
  media(s);
}

/** Séance du créateur : une répétition de plus de la série, ou un passage de plus du bloc en cours. */
export function repeatPart(kind: RepeatKind): boolean {
  if (!current || current.run.status === 'finished') return false;
  const r = repeatOnce(current.phases, current.run.index, kind);
  if (!r) return false;
  const run = T.replacePhases(current.run, r.phases, r.at, r.count);
  if (run === current.run) return false;
  const s = { ...current, phases: run.phases, run };
  set(s);
  reschedule(s, false);
  media(s);
  return true;
}

/** Arrête la séance (bouton « Terminer ») : elle passe à l'état terminé. */
export function finishNow(): void {
  if (!current) return;
  audio.cancel();
  set({ ...current, run: T.stop(current.run, now()) });
  finished();
}

/** Abandonne et oublie la séance. */
export function discard(): void {
  audio.cancel();
  stopLoop();
  setMediaSession('', '', null);
  set(null);
}

export const clock = now;

/**
 * Reprend la séance enregistrée si l'app a été fermée pendant une séance.
 * Renvoie la séance reprise (ou null).
 */
export function restoreSession(): Session | null {
  if (current) return current;
  const s = load();
  if (!s) return null;
  current = s;
  emit();
  if (s.run.status === 'running') {
    // Rattrape les phases écoulées pendant la fermeture, puis relance le chrono.
    const { state, events } = T.tick(s.run, now());
    const caught = { ...s, run: state };
    set(caught);
    if (events.some((e) => e.type === 'finish')) finished();
    else {
      reschedule(caught, false);
      media(caught);
      loop();
    }
  }
  return current;
}

audio.setTrackEndHandler(() => {
  // Piste terminée avant la séance (durée bornée) : on prépare la suite.
  if (current?.run.status === 'running') reschedule(current, false);
});

if (typeof document !== 'undefined') {
  // Écran verrouillé, appel, autre app : le téléphone peut suspendre l'audio, et les bips
  // programmés à l'avance repartiraient en retard. Au retour, on les reprogramme
  // depuis le temps réel de la séance.
  const resync = (needGesture: boolean) => {
    if (!current || current.run.status !== 'running') return;
    if (needGesture && audio.isRunning() && !audio.trackStalled()) return;
    // La piste de séance a continué à jouer : elle est toujours calée, rien à refaire.
    if (audio.trackPlaying()) return;
    audio.unlock();
    reschedule(current, false);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') resync(false);
  });
  // iPhone ne relance l'audio que pendant un tap.
  document.addEventListener('pointerdown', () => resync(true), { capture: true, passive: true });
}
