import { useEffect, useMemo, useState } from 'react';
import { clearDraft, listDrafts, onDraftsChange } from '../lib/drafts';
import { useCurrentProfile, useLogs, useProfiles, useSchedules, useSettings, useWorkouts } from '../data/hooks';
import { initials } from './Profile';
import { occurrencesBetween } from '../data/schedule';
import { MODE_COLORS } from '../data/types';
import { blockSummary, estimateWorkout } from '../engine/phases';
import { addDays, fmtClock, fmtDuration, fmtLongDate, isoDate, parseIsoDate } from '../lib/format';
import { launchWorkout } from '../lib/launch';
import { go } from '../lib/router';
import { postpone } from '../data/actions';
import { IconGrid, IconHistory, IconList, IconPlay } from '../ui/icons';
import { useSession } from '../engine/session';

function greeting(d: Date): string {
  const h = d.getHours();
  if (h < 5) return 'Encore debout ?';
  if (h < 12) return 'Bonjour';
  if (h < 18) return 'Prêt à bouger';
  return 'Bonsoir';
}

export function Home() {
  const today = new Date();
  const todayIso = isoDate(today);
  const schedules = useSchedules();
  const workouts = useWorkouts();
  const logs = useLogs();
  const settings = useSettings();
  const session = useSession();
  const profile = useCurrentProfile();
  const [drafts, setDrafts] = useState(listDrafts);
  useEffect(() => onDraftsChange(() => setDrafts(listDrafts())), []);
  const profiles = useProfiles();

  const byId = useMemo(() => new Map((workouts ?? []).map((w) => [w.id, w])), [workouts]);
  const occ = useMemo(
    () => occurrencesBetween(schedules ?? [], todayIso, isoDate(addDays(today, 14))).filter((o) => byId.has(o.sched.workoutId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schedules, byId, todayIso],
  );
  const todays = occ.filter((o) => o.date === todayIso && o.status === 'planned');
  const next = todays[0] ?? null;
  const later = !next ? occ.find((o) => o.status === 'planned' && o.date > todayIso) : undefined;
  const last = logs?.[0];
  const running = session && session.run.status !== 'finished';

  return (
    <main className="screen">
      <div className="page-head">
        <div>
          <h1 className="page-title">{greeting(today)}{profile && (profiles?.length ?? 0) > 1 ? ` ${profile.name}` : ''}</h1>
          <p className="slogan">Un peu Pulse chaque jour</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <a className="icon-btn" href="#/seances?tab=historique" aria-label="Historique">
            <IconHistory size={20} />
          </a>
          <a className="profile-btn" href="#/profil" aria-label={`Mon compte${profile ? ` : ${profile.name}` : ''}`}>
            {profile ? initials(profile.name) : ''}
          </a>
        </div>
      </div>

      {running && (
        <div className="banner">
          <span>Une séance est en cours : <b>{session.workout.name}</b></span>
          <button className="btn small" onClick={() => go('/chrono')}>Reprendre</button>
        </div>
      )}
      {drafts.map((d) => (
        <div key={d.path} className="banner">
          <span>Séance en création, pas encore enregistrée : <b>{d.name || 'Séance sans nom'}</b></span>
          <span style={{ display: 'flex', gap: 6, flex: 'none' }}>
            <button className="btn small" onClick={() => go(d.path)}>Reprendre</button>
            <button className="btn small ghost" onClick={() => { if (window.confirm('Jeter ce brouillon ? Les changements non enregistrés seront perdus.')) clearDraft(d.path); }}>Jeter</button>
          </span>
        </div>
      ))}
      {session && !running && (
        <div className="banner">
          <span>Séance terminée, pas encore enregistrée : <b>{session.workout.name}</b></span>
          <button className="btn small" onClick={() => go('/resultat')}>Enregistrer</button>
        </div>
      )}

      {next ? (() => {
        const w = byId.get(next.sched.workoutId)!;
        const others = todays.length - 1;
        return (
          <section className="today-card" aria-label="Séance du jour">
            <div className="meta">
              <span>Séance du jour · {next.time}{others > 0 ? ` · +${others}` : ''}</span>
              <span className="pill">{fmtDuration(estimateWorkout(w))}</span>
            </div>
            <div className="title">{w.name}</div>
            <div className="pills">
              {w.blocks.slice(0, 4).map((b) => <span key={b.id} className="pill">{blockSummary(b)}</span>)}
            </div>
            <button className="btn" onClick={() => launchWorkout(w, settings, { scheduledId: next.sched.id, scheduledDate: next.date })}>
              <IconPlay size={16} />Démarrer
            </button>
            <button className="btn small lite" onClick={() => void postpone(next.sched, next.date)}>Décaler à demain</button>
          </section>
        );
      })() : (
        <section className="today-card empty-day" aria-label="Séance du jour">
          <div className="meta"><span>Aujourd’hui</span></div>
          <div className="title">Rien de prévu</div>
          {later && (
            <span className="hint">
              Prochaine : {byId.get(later.sched.workoutId)?.name}, {fmtLongDate(parseIsoDate(later.date)).toLowerCase()} à {later.time}
            </span>
          )}
          <button className="btn" onClick={() => go('/planifier')}>Planifier une séance</button>
        </section>
      )}

      <section className="big-tiles" aria-label="Lancer une séance">
        <button className="big-tile" style={{ background: MODE_COLORS.tabata }} onClick={() => go('/seances')}>
          <IconList size={40} />
          Ma séance
        </button>
        <button className="big-tile" style={{ background: MODE_COLORS.emom }} onClick={() => go('/types')}>
          <IconGrid size={40} />
          Types de séances
        </button>
      </section>

      {last && (
        <section className="section">
          <h2 className="section-title">Dernière séance</h2>
          <a className="item" href={`#/historique/${last.id}`}>
            <div className="item-main">
              <span className="item-title">{last.workoutName}</span>
              <span className="item-sub">{fmtLongDate(new Date(last.startedAt))}{last.rpe ? ` · RPE ${last.rpe}` : ''}</span>
            </div>
            <span className="item-end">{fmtClock(last.durationSec)}</span>
          </a>
        </section>
      )}
    </main>
  );
}
