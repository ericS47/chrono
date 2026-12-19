import { useEffect, useState } from 'react';
import * as S from '../engine/session';
import * as T from '../engine/timer';
import type { Phase } from '../engine/phases';
import { canRepeat } from '../engine/extend';
import { blockTitle, estimateWorkout } from '../engine/phases';
import { fmtClock, fmtShort } from '../lib/format';
import { go } from '../lib/router';
import { useSettings } from '../data/hooks';
import { launchWorkout } from '../lib/launch';
import { enterFullscreen, exitFullscreen } from '../lib/platform';
import { Sheet } from '../ui/kit';
import { ExerciseFigure } from '../anim/Figure';
import { phaseAnims, upcomingExercises } from '../anim/phase';
import {
  IconArrowRight, IconClose, IconExpand, IconFlag, IconSkip, IconMinus, IconMute, IconPause, IconPlay, IconPlus, IconPrev, IconSound,
} from '../ui/icons';

const R = 138;
const CIRC = 2 * Math.PI * R;

function useNow(active: boolean): number {
  const [now, setNow] = useState(S.clock());
  useEffect(() => {
    if (!active) {
      setNow(S.clock());
      return;
    }
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      if (t - last > 90) {
        last = t;
        setNow(S.clock());
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    // Secours si requestAnimationFrame est suspendu (onglet caché) : rafraîchit au retour.
    const vis = () => setNow(S.clock());
    document.addEventListener('visibilitychange', vis);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [active]);
  return now;
}

function phaseWord(ph: Phase): string {
  if (ph.kind === 'prep') return 'PRÊT ?';
  if (ph.kind === 'rest') return 'REPOS';
  if (ph.action === 'setDone') return `SÉRIE ${ph.set ?? ''}`.trim();
  if (ph.mode === 'stopwatch') return 'CHRONO';
  if (ph.mode === 'fortime') return 'FOR TIME';
  if (ph.mode === 'amrap') return 'AMRAP';
  return 'EFFORT';
}

function bigNumber(ph: Phase, elapsedMs: number, remainingMs: number | null): { text: string; long: boolean } {
  if (ph.countUp || remainingMs === null) {
    const t = fmtClock(elapsedMs / 1000);
    return { text: t, long: t.length > 5 };
  }
  const sec = Math.ceil(remainingMs / 1000);
  if (sec < 60) return { text: String(sec).padStart(2, '0'), long: false };
  const t = fmtClock(sec);
  return { text: t, long: t.length > 5 };
}

function mainLabel(phases: Phase[], i: number): string {
  const ph = phases[i];
  const nextPh = phases[i + 1];
  if (ph.action === 'setDone') return 'Série terminée';
  if (ph.action === 'done') return 'Terminé';
  if (!nextPh) return 'Terminer';
  if (ph.kind === 'prep') return 'Go';
  if (ph.kind === 'rest') return 'Reprendre l’effort';
  if (nextPh.kind === 'rest') return 'Passer au repos';
  return 'Suivant';
}

const ADD_DURATIONS = [15, 30, 45, 60, 90, 120, 180];

/**
 * Ajout pendant la séance. Séance du créateur : une série de plus, un bloc de plus, ou autre ;
 * « Autre » (et les autres séances) : effort ou repos ajouté juste après l'étape en cours.
 */
function AddStepSheet({ phases, index, onClose }: { phases: Phase[]; index: number; onClose: () => void }) {
  const ph = phases[index];
  const can = canRepeat(phases, index);
  const [view, setView] = useState<'choice' | 'step'>(can.series || can.group ? 'choice' : 'step');
  const [kind, setKind] = useState<'work' | 'rest'>('rest');
  const [dur, setDur] = useState(30);
  if (view === 'choice') {
    const sets = ph.sets ?? 1;
    // Bloc de travail en cours : le nombre de passages est porté par la phase si l'étape n'est pas dans une série.
    const passes = phases.find((p, j) => j >= index && p.groupId === ph.groupId && p.rounds)?.rounds ?? 1;
    const add = (k: 'series' | 'group') => { S.repeatPart(k); onClose(); };
    return (
      <Sheet title="Ajouter" onClose={onClose}>
        <div className="list">
          {can.series && (
            <button className="item" onClick={() => add('series')}>
              <div className="item-main">
                <span className="item-title">Une série de plus</span>
                <span className="item-sub">{sets} → {sets + 1} séries, à la fin de la série en cours</span>
              </div>
            </button>
          )}
          {can.group && (
            <button className="item" onClick={() => add('group')}>
              <div className="item-main">
                <span className="item-title">Un bloc de plus</span>
                <span className="item-sub">{ph.detail ? `« ${ph.detail} » : ` : ''}{passes} → {passes + 1} passages, à la fin du bloc en cours</span>
              </div>
            </button>
          )}
          <button className="item" onClick={() => setView('step')}>
            <div className="item-main">
              <span className="item-title">Autre</span>
              <span className="item-sub">Un effort ou un repos, juste après l’étape en cours</span>
            </div>
          </button>
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet title="Ajouter une étape" onClose={onClose}>
      <div className="add-kind">
        <button className="effort" aria-pressed={kind === 'work'} onClick={() => setKind('work')}>Effort</button>
        <button className="rest" aria-pressed={kind === 'rest'} onClick={() => setKind('rest')}>Repos</button>
      </div>
      <div className="chips">
        {ADD_DURATIONS.map((v) => (
          <button key={v} className="chip" aria-pressed={v === dur} onClick={() => setDur(v)}>{v < 60 ? `${v} s` : fmtClock(v)}</button>
        ))}
      </div>
      <p className="hint">L’étape se place juste après celle en cours. La séance continue pendant ce temps.</p>
      <button className="btn block" onClick={() => { S.insertStep(kind, dur); onClose(); }}>Ajouter après l’étape en cours</button>
    </Sheet>
  );
}

/** Téléphone tenu en portrait (le paysage garde sa mise en page). */
function usePortrait(): boolean {
  const q = '(orientation: portrait)';
  const [v, setV] = useState(() => window.matchMedia?.(q).matches ?? true);
  useEffect(() => {
    const mq = window.matchMedia?.(q);
    if (!mq) return;
    const fn = () => setV(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  return v;
}

export function TimerScreen() {
  const portrait = usePortrait();
  const session = S.useSession();
  const settings = useSettings();
  const running = session?.run.status === 'running';
  const now = useNow(!!running);
  const [confirm, setConfirm] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [adding, setAdding] = useState(false);
  const zoomed = zoom && !!session && session.run.status !== 'idle' && session.run.status !== 'finished';

  // On quitte le plein écran du téléphone en quittant le chrono ou l'affichage agrandi.
  useEffect(() => {
    if (!zoomed) return;
    return () => exitFullscreen();
  }, [zoomed]);

  if (!session) {
    return (
      <main className="screen no-nav">
        <p className="empty">Aucune séance en cours.</p>
        <button className="btn" onClick={() => go('/', true)}>Retour à l’accueil</button>
      </main>
    );
  }

  const { run, phases, workout } = session;
  if (run.status === 'finished') {
    return (
      <div className="timer done">
        <div className="timer-body" style={{ justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}>
          <span className="ring-phase">BRAVO</span>
          <span className="ring-time long">{fmtClock(T.activeTime(run) / 1000)}</span>
          <button className="btn" onClick={() => go('/resultat', true)}>Voir le résultat</button>
        </div>
      </div>
    );
  }

  const ph = phases[run.index];
  const idle = run.status === 'idle';
  const el = T.elapsed(run, now);
  const rem = T.remaining(run, now);
  const prog = ph.duration ? T.progress(run, now) : (el / 1000 % 60) / 60;
  const big = bigNumber(ph, el, rem);
  const blocks = workout.blocks.length;
  const totalLeft = T.totalRemaining(run, now) / 1000;
  const prepPhase = phases[0]?.kind === 'prep' ? phases[0].duration ?? 0 : 0;
  const cls = idle ? 'idle' : ph.kind;
  const nextPh = phases[run.index + 1];
  const sub = ph.kind === 'rest'
    ? ph.detail?.startsWith('Ensuite') ? ph.detail : nextPh ? `Ensuite : ${nextPh.label}` : 'Respire, c’est presque fini'
    : ph.kind === 'work' && !['AMRAP', 'For Time', 'Chrono', 'Effort', 'Minuteur'].includes(ph.label) ? ph.label : ph.detail ?? '';
  const sub2 = ph.kind === 'work' && sub === ph.label ? ph.detail : undefined;
  const rounds = run.roundCount[ph.blockIndex] ?? 0;
  const laps = run.laps[run.index] ?? [];

  const changePrep = (v: number) => {
    const w = { ...workout };
    launchWorkout(w, settings, { quick: session.quick, scheduledId: session.scheduledId, scheduledDate: session.scheduledDate, prepSeconds: v });
  };

  // Tour / série
  let roundLabel = 'Tour';
  let roundValue = '—';
  if (ph.rounds && ph.round) roundValue = `${ph.round} / ${ph.rounds}`;
  else if (ph.sets && ph.set) {
    roundLabel = 'Série';
    roundValue = `${ph.set} / ${ph.sets}`;
  }

  const openZoom = () => {
    enterFullscreen();
    setZoom(true);
  };

  const block = workout.blocks[ph.blockIndex];
  const showExercises = ph.roundCounter && block && block.exercises.some((e) => e.name.trim());
  // Animation de l'exercice (réglage activé par défaut) : seulement pendant l'effort.
  const anims = settings.anim.enabled && !idle && !ph.laps ? phaseAnims(ph, block) : [];
  // Plusieurs exercices (AMRAP…) : on les montre à tour de rôle, 8 s chacun.
  const anim = anims.length ? anims[Math.floor(el / 8000) % anims.length] : null;
  // Pendant le repos (et la préparation) : les noms des exercices du bloc qui suit.
  const coming = settings.anim.enabled && !ph.laps && !anim ? upcomingExercises(phases, run.index, workout.blocks) : null;
  const shown = anim;

  if (zoomed) {
    // En haut à gauche : avancement dans le bloc de travail (créateur de séance), la série étant déjà
    // rappelée sous le temps ; pour les autres modes, le tour en cours.
    const zoomCount = ph.steps ? `Bloc : ${ph.step}/${ph.steps}`
      : block?.params.timeline?.length || roundValue === '—' ? null : roundValue.replace(/ /g, '');
    const reps = [sub, sub2].filter(Boolean).join(' · ');
    // Bloc répété : le coin compte déjà les passages, on rappelle plutôt la série en cours sous le temps.
    const byPass = !!ph.steps && !!ph.rounds && ph.steps === ph.rounds && ph.step === ph.round;
    const zoomRound = byPass ? (ph.sets && ph.set ? `Série ${ph.set} / ${ph.sets}` : null) : roundValue !== '—' ? `${roundLabel} ${roundValue}` : null;
    // Reste de la séance : une ligne discrète en haut, avec une fine barre de progression.
    const total = phases.reduce((t, p) => t + (p.duration ?? 0), 0);
    const done = total > 0 ? Math.min(1, 1 - totalLeft / total) : 0;
    const nextText = nextPh
      ? `Ensuite : ${nextPh.kind === 'rest' ? 'Repos' : nextPh.label}${nextPh.duration ? ` ${fmtShort(nextPh.duration)}` : ''}`
      : 'Dernière phase';
    return (
      <div className={`timer zoom ${cls}${shown ? ' has-anim' : ''}`} role="button" tabIndex={0} aria-label="Quitter l’affichage agrandi" onClick={() => setZoom(false)}>
        <div className="zoom-rest" data-testid="zoom-rest">
          <div className="zoom-rest-row">
            <span className="num">{totalLeft > 0 ? `Reste ${fmtClock(totalLeft)}` : `Écoulé ${fmtClock(el / 1000)}`}</span>
            <span className="zoom-next">{nextText}</span>
          </div>
          {total > 0 && <div className="zoom-bar"><i style={{ width: `${done * 100}%` }} /></div>}
          {zoomCount && <span className="zoom-count num" data-testid="zoom-count">{zoomCount}</span>}
        </div>
        <span className="zoom-phase">{run.status === 'paused' ? 'EN PAUSE' : phaseWord(ph)}</span>
        {coming && portrait ? (
          // Repos, en portrait : le temps à gauche, les exercices à venir à droite, un par ligne.
          <div className="zoom-split">
            <span className={`zoom-time num ${big.text.length > 5 ? 'xl' : big.text.length > 2 ? 'long' : ''}`} data-testid="zoom-value">{big.text}</span>
            <div className="zoom-coming" data-testid="zoom-coming">
              <span>À suivre{coming.title ? ` · ${coming.title}` : ''}</span>
              {coming.names.map((n, i) => <b key={i}>{n}</b>)}
            </div>
          </div>
        ) : (
          <span className={`zoom-time num ${big.long ? 'long' : ''}`} data-testid="zoom-value">{big.text}</span>
        )}
        <div className="zoom-info">
          {ph.roundCounter
            ? <b>{rounds} tour{rounds > 1 ? 's' : ''}</b>
            : zoomRound && <b>{zoomRound}</b>}
          {reps && !(coming && portrait) && <span>{reps}</span>}
        </div>
        {/* Raccourcis : sans quitter l'affichage agrandi. */}
        {shown && (
          <div className="zoom-anim" data-testid="zoom-anim">
            <ExerciseFigure exercise={shown.id} avatar={settings.anim.avatar} playing={running} />
          </div>
        )}
        {coming && !portrait && (
          <div className="zoom-coming-line" data-testid="zoom-coming">
            <span>À suivre{coming.title ? ` · ${coming.title}` : ''}</span>
            <b>{coming.names.join(' · ')}</b>
          </div>
        )}
        <div className="zoom-ctl" onClick={(e) => e.stopPropagation()}>
          <button aria-label="Revenir en arrière" onClick={() => S.back()}><IconPrev size={26} /></button>
          <button className="main" aria-label={running ? 'Pause' : 'Reprendre'} onClick={() => S.toggle()}>
            {running ? <IconPause size={30} /> : <IconPlay size={30} />}
          </button>
          <button aria-label="Étape suivante" onClick={() => S.skip()}><IconSkip size={26} /></button>
        </div>
        <button className="zoom-add" aria-label="Ajouter une étape" onClick={(e) => { e.stopPropagation(); setAdding(true); }}><IconPlus size={26} /></button>
        {adding && (
          <div onClick={(e) => e.stopPropagation()}>
            <AddStepSheet phases={phases} index={run.index} onClose={() => setAdding(false)} />
          </div>
        )}
        <span className="zoom-hint">Touchez l’écran pour revenir</span>
      </div>
    );
  }

  const upcoming = phases.slice(run.index, run.index + 3);

  return (
    <div className={`timer ${cls}${shown ? ' has-anim' : ''}`}>
      <div className="timer-top">
        <button className="icon-btn" aria-label="Arrêter" onClick={() => (idle ? (S.discard(), go('/', true)) : setConfirm(true))}>
          <IconClose size={18} />
        </button>
        <div className="center">
          <span>{blocks > 1 ? `Bloc ${ph.blockIndex + 1} / ${blocks}` : block && blockTitle(block) !== workout.name ? blockTitle(block) : 'Pulse'}</span>
          <b>{workout.name}</b>
        </div>
        <div className="timer-top-right">
          {!idle && (
            <button className="icon-btn" aria-label="Agrandir le chrono" onClick={openZoom}>
              <IconExpand size={18} />
            </button>
          )}
          <button className="icon-btn" aria-label={session.muted ? 'Réactiver le son' : 'Couper le son'} onClick={() => S.setMuted(!session.muted)}>
            {session.muted ? <IconMute size={18} /> : <IconSound size={18} />}
          </button>
        </div>
      </div>

      <div className="timer-body">
        <div className="ring">
          <svg viewBox="0 0 300 300" aria-hidden="true">
            <circle cx="150" cy="150" r={R} fill="rgba(255,255,255,0.18)" stroke="rgba(20,24,58,0.15)" strokeWidth="12" />
            {!idle && (
              <circle
                cx="150" cy="150" r={R} fill="none" stroke="#14183A" strokeWidth="12" strokeLinecap="round"
                strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - prog)} transform="rotate(-90 150 150)"
              />
            )}
          </svg>
          <div className="ring-inner" aria-live="off">
            {idle ? (
              <>
                <span className="ring-phase">PRÊT ?</span>
                <span className="ring-time long num">{fmtClock(estimateWorkout(workout))}</span>
                <span className="ring-sub">durée estimée</span>
              </>
            ) : (
              <>
                <span className="ring-phase">{phaseWord(ph)}</span>
                <span className={`ring-time num ${big.long ? 'long' : ''}`} data-testid="timer-value">{big.text}</span>
                {/* Déjà écrit dans la carte en dessous (exercice animé, ou « À suivre » au repos) : pas de doublon. */}
                {!((anim && sub === anim.name) || (coming && ph.kind !== 'work')) && <span className="ring-sub">{sub}</span>}
                {sub2 && <span className="ring-sub" style={{ fontWeight: 600 }}>{sub2}</span>}
              </>
            )}
          </div>
        </div>

        <div className="timer-side">
          {idle ? (
            <div className="glass">
              <div className="counter">
                <span style={{ fontWeight: 700 }}>Préparation<br /><b style={{ fontSize: 24 }}>{prepPhase} s</b></span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button aria-label="Préparation : moins" onClick={() => changePrep(Math.max(0, prepPhase - 5))}><IconMinus size={18} /></button>
                  <button aria-label="Préparation : plus" onClick={() => changePrep(Math.min(60, prepPhase + 5))}><IconPlus size={18} /></button>
                </div>
              </div>
            </div>
          ) : (
            <div className="timer-stats">
              {ph.roundCounter ? (
                <div className="glass">
                  <span>Tours faits</span>
                  <div className="counter">
                    <b data-testid="round-count">{rounds}</b>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button aria-label="Retirer un tour" onClick={() => S.addRound(-1)}><IconMinus size={18} /></button>
                      <button aria-label="Ajouter un tour" onClick={() => S.addRound(1)}><IconPlus size={18} /></button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="glass"><span>{roundLabel}</span><b>{roundValue}</b></div>
              )}
              <div className="glass">
                <span>{totalLeft > 0 ? 'Restant' : 'Écoulé'}</span>
                <b className="num">{fmtClock(totalLeft > 0 ? totalLeft : el / 1000)}</b>
              </div>
            </div>
          )}

          {ph.laps && !idle ? (
            <div className="glass laps">
              {laps.length ? laps.map((l, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Tour {i + 1}</span><span className="num">{fmtClock((l - (laps[i - 1] ?? 0)) / 1000)} · {fmtClock(l / 1000)}</span>
                </div>
              )).reverse() : <span>Touchez « Tour » pour marquer un temps intermédiaire.</span>}
            </div>
          ) : anim ? (
            <div className="glass anim-card" data-testid="anim-card">
              <ExerciseFigure exercise={anim.id} avatar={settings.anim.avatar} playing={running} />
              <div className={`anim-text${showExercises ? '' : ' split'}`}>
                {showExercises ? block.exercises.filter((e) => e.name.trim()).map((e, i) => {
                  const name = [e.reps, e.name].filter(Boolean).join(' ');
                  return <span key={i} className={name === anim.name ? 'on' : ''}>{name}{e.load ? ` · ${e.load}` : ''}</span>;
                }) : (
                  <>
                    <b>{anim.name}</b>
                    {nextPh && <span className="anim-next">Ensuite : {nextPh.kind === 'rest' ? 'Repos' : nextPh.label}{nextPh.duration ? ` ${fmtShort(nextPh.duration)}` : ''}</span>}
                  </>
                )}
              </div>
            </div>
          ) : coming ? (
            <div className="glass coming-card" data-testid="coming-card">
              <span className="coming-title">À suivre{coming.title ? ` · ${coming.title}` : ''}</span>
              {coming.names.map((n, i) => <b key={i}>{n}</b>)}
            </div>
          ) : showExercises ? (
            <div className="glass ex-list">
              {block.exercises.filter((e) => e.name.trim()).map((e, i) => (
                <span key={i}>{[e.reps, e.name].filter(Boolean).join(' ')}{e.load ? ` · ${e.load}` : ''}</span>
              ))}
            </div>
          ) : (
            <div className="glass upcoming">
              {upcoming.map((u, i) => (
                <div key={run.index + i}>
                  <span>{u.kind === 'prep' ? 'Préparation' : u.label}</span>
                  <span>{i === 0 && !idle ? 'maintenant' : u.duration ? fmtShort(u.duration) : u.round ? `tour ${u.round}` : u.set ? `série ${u.set}` : ''}</span>
                </div>
              ))}
            </div>
          )}

          <div className="timer-controls">
            {idle ? (
              <button className="main" onClick={() => S.begin()}>
                <IconPlay size={18} />Démarrer
              </button>
            ) : (
              <>
                <button className="glass-btn" aria-label="Revenir en arrière" onClick={() => S.back()}><IconPrev size={20} /></button>
                <button className="glass-btn" aria-label={running ? 'Pause' : 'Reprendre'} onClick={() => S.toggle()}>
                  {running ? <IconPause size={22} /> : <IconPlay size={22} />}
                </button>
                {ph.laps ? (
                  <>
                    <button className="tap-round" style={{ flex: 1 }} onClick={() => S.lap()} disabled={!running}>Tour</button>
                    <button className="main" onClick={() => S.skip()}><IconFlag size={18} />Terminé</button>
                  </>
                ) : (
                  <button className="main" onClick={() => S.skip()}>
                    {mainLabel(phases, run.index)}<IconArrowRight size={18} />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {run.status === 'paused' && !confirm && (
        <span style={{ position: 'absolute', top: 'calc(74px + var(--safe-top))', left: 0, right: 0, textAlign: 'center', fontWeight: 800 }}>EN PAUSE</span>
      )}

      {confirm && (
        <div className="confirm" onClick={() => setConfirm(false)}>
          <div className="card" role="dialog" aria-label="Arrêter la séance" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 20, fontWeight: 800 }}>Arrêter la séance ?</h2>
            <button className="btn" onClick={() => { setConfirm(false); S.finishNow(); }}>Terminer maintenant</button>
            <button className="btn danger" onClick={() => { S.discard(); go('/', true); }}>Abandonner sans enregistrer</button>
            <button className="btn secondary" onClick={() => setConfirm(false)}>Continuer</button>
          </div>
        </div>
      )}
    </div>
  );
}
