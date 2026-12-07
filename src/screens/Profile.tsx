import { useMemo, useState } from 'react';
import { db, deleteProfile, switchProfile } from '../data/db';
import { useCurrentProfile, useLogs, useProfiles, useSchedules, useSettings, useWeights, useWorkouts } from '../data/hooks';
import { activeWeekStreak, occurrencesBetween, type Occurrence } from '../data/schedule';
import { ageFrom, birthYearFromAge, bmi, bmiCategory, latestWeight, weeklySummary, type WeekSummary } from '../data/stats';
import { postpone, setOccurrenceStatus } from '../data/actions';
import type { Profile, WeightEntry } from '../data/types';
import { addDays, cap, dayName, fmtDuration, isoDate, monthName, parseIsoDate, uid } from '../lib/format';
import { launchWorkout } from '../lib/launch';
import { go } from '../lib/router';
import { ChangeWorkoutSheet } from '../ui/ChangeWorkoutSheet';
import { Empty, Sheet, TopBar } from '../ui/kit';
import { IconEdit, IconPlus } from '../ui/icons';

const WEEKS = 8;
const kg = (v: number) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} kg`;
const shortDate = (iso: string) => parseIsoDate(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
export const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('') || '?';

/** « Mon compte » : profil en cours, fiche, résumés par semaine, programmation et poids. */
export function ProfileScreen() {
  const profiles = useProfiles();
  const profile = useCurrentProfile();
  const logs = useLogs();
  const schedules = useSchedules();
  const workouts = useWorkouts();
  const weights = useWeights(profile?.id);
  const settings = useSettings();
  const [editing, setEditing] = useState<Profile | 'new' | null>(null);
  const [weighing, setWeighing] = useState(false);
  const [changing, setChanging] = useState<Occurrence | null>(null);

  const now = new Date();
  const todayIso = isoDate(now);
  const byId = useMemo(() => new Map((workouts ?? []).map((w) => [w.id, w])), [workouts]);
  const known = useMemo(() => (schedules ?? []).filter((s) => byId.has(s.workoutId)), [schedules, byId]);
  const weeks = useMemo(() => weeklySummary(logs ?? [], known, now, WEEKS), [logs, known, todayIso]); // eslint-disable-line react-hooks/exhaustive-deps
  const upcoming = useMemo(
    () => occurrencesBetween(known, todayIso, isoDate(addDays(now, 13))).filter((o) => o.status === 'planned'),
    [known, todayIso], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!profiles || !profile || !logs || !weights) return null;

  const cur = weeks[weeks.length - 1];
  const last = latestWeight(weights);
  const age = ageFrom(profile.birthYear, now);
  const imc = bmi(last?.kg, profile.heightCm);
  const avgSessions = weeks.reduce((t, w) => t + w.done, 0) / WEEKS;
  const avgDuration = weeks.reduce((t, w) => t + w.durationSec, 0) / WEEKS;
  const streak = activeWeekStreak(logs.map((l) => new Date(l.startedAt)), now);

  return (
    <main className="screen no-nav">
      <TopBar title="Mon compte" right={<button className="icon-btn" aria-label="Modifier le profil" onClick={() => setEditing(profile)}><IconEdit size={18} /></button>} />

      <div className="profile-switch" role="group" aria-label="Profils">
        {profiles.map((p) => (
          <button key={p.id} className={`profile-chip ${p.id === profile.id ? 'on' : ''}`} aria-pressed={p.id === profile.id} onClick={() => void switchProfile(p.id)}>
            <span className="avatar-dot" aria-hidden="true">{initials(p.name)}</span>{p.name}
          </button>
        ))}
        <button className="profile-chip add" onClick={() => setEditing('new')}><IconPlus size={14} />Nouveau profil</button>
      </div>

      <section className="section" aria-label="Fiche">
        <div className="stats stats-4">
          <div className="stat"><b>{age ?? '—'}</b><span>{age !== null ? 'ans' : 'âge'}</span></div>
          <div className="stat"><b>{profile.heightCm ? `${profile.heightCm}` : '—'}</b><span>{profile.heightCm ? 'cm' : 'taille'}</span></div>
          <div className="stat"><b>{last ? kg(last.kg).replace(' kg', '') : '—'}</b><span>{last ? 'kg' : 'poids'}</span></div>
          <div className="stat"><b>{imc !== null ? imc.toLocaleString('fr-FR') : '—'}</b><span>{imc !== null ? `IMC · ${bmiCategory(imc).toLowerCase()}` : 'IMC'}</span></div>
        </div>
        {(age === null || !profile.heightCm || !last) && (
          <p className="hint">
            {!last && !profile.heightCm ? 'Ajoute ta taille et une pesée pour voir ton IMC.' : !last ? 'Ajoute une pesée pour voir ton IMC.' : !profile.heightCm ? 'Ajoute ta taille pour voir ton IMC.' : 'Ajoute ton âge dans le profil.'}
          </p>
        )}
      </section>

      <section className="section">
        <h2 className="section-title">Cette semaine</h2>
        <div className="stats">
          <div className="stat"><b>{cur.done}</b><span>séance{cur.done > 1 ? 's' : ''} faite{cur.done > 1 ? 's' : ''}</span></div>
          <div className="stat"><b>{fmtDuration(cur.durationSec)}</b><span>d’effort</span></div>
          <div className="stat"><b>{cur.plannedDone} / {cur.planned}</b><span>prévues faites</span></div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Séances par semaine</h2>
          <span className="hint">{WEEKS} dernières semaines</span>
        </div>
        <WeekChart weeks={weeks} />
        <div className="stats">
          <div className="stat"><b>{avgSessions.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}</b><span>séances par semaine en moyenne</span></div>
          <div className="stat"><b>{fmtDuration(Math.round(avgDuration))}</b><span>d’effort par semaine en moyenne</span></div>
          <div className="stat"><b>{streak}</b><span>semaine{streak > 1 ? 's' : ''} active{streak > 1 ? 's' : ''} d’affilée</span></div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Programmation à venir</h2>
          <button className="link-btn" onClick={() => go('/planning')}>Planning</button>
        </div>
        {upcoming.length ? (
          <div className="list">
            {upcoming.slice(0, 5).map((o) => {
              const w = byId.get(o.sched.workoutId)!;
              const d = parseIsoDate(o.date);
              return (
                <div key={o.sched.id + o.date} className="card plan-card">
                  <div className="slot-head">
                    <a className="item-title" href={`#/planifier?edit=${o.sched.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>{w.name}</a>
                    <span className="hint">{o.date === todayIso ? 'Aujourd’hui' : cap(dayName(d))} {d.getDate()} {monthName(d.getMonth())} · {o.time}</span>
                  </div>
                  <div className="btn-row">
                    <button className="btn small" onClick={() => launchWorkout(w, settings, { scheduledId: o.sched.id, scheduledDate: o.date })}>Lancer</button>
                    <button className="btn small secondary" onClick={() => setChanging(o)}>Changer</button>
                    <button className="btn small secondary" onClick={() => void postpone(o.sched, o.date)}>Décaler</button>
                    <button className="btn small secondary" onClick={() => void setOccurrenceStatus(o.sched.id, o.date, 'skipped')}>Sauter</button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <Empty>Rien de prévu ces deux prochaines semaines.</Empty>
        )}
        <button className="btn secondary" onClick={() => go(`/planifier?date=${todayIso}`)}><IconPlus size={16} />Planifier une séance</button>
      </section>

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Poids</h2>
          <button className="link-btn" onClick={() => setWeighing(true)}>Ajouter une pesée</button>
        </div>
        {weights.length ? <WeightChart list={weights} /> : <Empty>Aucune pesée pour l’instant.</Empty>}
        {weights.length > 0 && (
          <div className="list">
            {[...weights].reverse().slice(0, 5).map((w) => (
              <div key={w.id} className="item">
                <div className="item-main"><span className="item-title">{kg(w.kg)}</span><span className="item-sub">{shortDate(w.date)} {parseIsoDate(w.date).getFullYear()}</span></div>
                <button className="link-btn" aria-label={`Supprimer la pesée du ${shortDate(w.date)}`} onClick={() => void db.weights.delete(w.id)}>Supprimer</button>
              </div>
            ))}
          </div>
        )}
      </section>

      {editing && <ProfileSheet profile={editing === 'new' ? null : editing} canDelete={profiles.length > 1} onClose={() => setEditing(null)} />}
      {weighing && <WeightSheet profileId={profile.id} last={last?.kg} onClose={() => setWeighing(false)} />}
      {changing && <ChangeWorkoutSheet occ={changing} onClose={() => setChanging(null)} />}
    </main>
  );
}

/** Barres : nombre de séances par semaine. Une seule série, valeur écrite sur la semaine choisie. */
function WeekChart({ weeks }: { weeks: WeekSummary[] }) {
  const [sel, setSel] = useState(weeks.length - 1);
  const W = 320, H = 132, top = 18, bottom = 22, gap = 10;
  const max = Math.max(3, ...weeks.map((w) => w.done));
  const bw = (W - gap * (weeks.length - 1)) / weeks.length;
  const y = (v: number) => top + (H - top - bottom) * (1 - v / max);
  const s = weeks[sel];
  return (
    <div className="card chart-card">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={`Séances par semaine : ${weeks.map((w) => w.done).join(', ')}`}>
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} className="chart-axis" />
        {weeks.map((w, i) => {
          const x = i * (bw + gap);
          const h = Math.max(0, y(0) - y(w.done));
          const label = shortDate(w.weekStart);
          return (
            <g key={w.weekStart} className={`chart-bar ${i === sel ? 'on' : ''}`} onClick={() => setSel(i)}>
              <title>{`Semaine du ${label} : ${w.done} séance${w.done > 1 ? 's' : ''}, ${fmtDuration(w.durationSec)}`}</title>
              <rect x={x} y={top - 6} width={bw} height={H - top} fill="transparent" />
              {h > 0 && <path d={barPath(x, y(w.done), bw, h)} className="chart-fill" />}
              {i === sel && <text x={x + bw / 2} y={y(w.done) - 5} textAnchor="middle" className="chart-value">{w.done}</text>}
              {(i === 0 || i === weeks.length - 1 || i === sel) && (
                <text x={i === 0 ? x : i === weeks.length - 1 ? x + bw : x + bw / 2} y={H - 6} textAnchor={i === 0 ? 'start' : i === weeks.length - 1 ? 'end' : 'middle'} className="chart-label">
                  {i === weeks.length - 1 ? 'Cette sem.' : label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <p className="hint chart-detail">
        {sel === weeks.length - 1 ? 'Cette semaine' : `Semaine du ${shortDate(s.weekStart)}`} : {s.done} séance{s.done > 1 ? 's' : ''} · {fmtDuration(s.durationSec)}
        {s.planned > 0 && ` · ${s.plannedDone} / ${s.planned} prévues`}
      </p>
    </div>
  );
}

/** Barre aux coins du haut arrondis (4 px), posée sur la ligne de base. */
function barPath(x: number, yTop: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  const b = yTop + h;
  return `M${x},${b}V${yTop + r}Q${x},${yTop} ${x + r},${yTop}H${x + w - r}Q${x + w},${yTop} ${x + w},${yTop + r}V${b}Z`;
}

/** Courbe du poids (une pesée par point), premier et dernier poids écrits. */
function WeightChart({ list }: { list: WeightEntry[] }) {
  const W = 320, H = 110, padX = 6, top = 20, bottom = 20;
  const pts = list;
  const min = Math.min(...pts.map((p) => p.kg)), max = Math.max(...pts.map((p) => p.kg));
  const span = Math.max(1, max - min);
  const t0 = parseIsoDate(pts[0].date).getTime(), t1 = parseIsoDate(pts[pts.length - 1].date).getTime();
  const x = (p: WeightEntry) => (pts.length === 1 || t1 === t0 ? W / 2 : padX + ((parseIsoDate(p.date).getTime() - t0) / (t1 - t0)) * (W - 2 * padX));
  const y = (v: number) => top + (H - top - bottom) * (1 - (v - (min - span * 0.15)) / (span * 1.3));
  const first = pts[0], lastP = pts[pts.length - 1];
  const diff = lastP.kg - first.kg;
  return (
    <div className="card chart-card">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={`Poids : de ${kg(first.kg)} à ${kg(lastP.kg)}`}>
        {pts.length > 1 && <polyline points={pts.map((p) => `${x(p)},${y(p.kg)}`).join(' ')} className="chart-line" />}
        {pts.map((p) => (
          <g key={p.id}>
            <title>{`${shortDate(p.date)} : ${kg(p.kg)}`}</title>
            <circle cx={x(p)} cy={y(p.kg)} r="12" fill="transparent" />
            <circle cx={x(p)} cy={y(p.kg)} r={p === lastP ? 4.5 : 3} className="chart-dot" />
          </g>
        ))}
        {pts.length > 1 && <text x={x(first)} y={H - 4} className="chart-label" textAnchor="start">{shortDate(first.date)}</text>}
        <text x={x(lastP)} y={H - 4} className="chart-label" textAnchor={pts.length > 1 ? 'end' : 'middle'}>{shortDate(lastP.date)}</text>
        <text x={W} y={11} className="chart-value" textAnchor="end">{kg(lastP.kg)}</text>
      </svg>
      {pts.length > 1 && (
        <p className="hint chart-detail">
          Depuis le {shortDate(first.date)} : {diff === 0 ? 'stable' : `${diff > 0 ? '+' : '−'}${kg(Math.abs(Math.round(diff * 10) / 10))}`}
        </p>
      )}
    </div>
  );
}

function ProfileSheet({ profile, canDelete, onClose }: { profile: Profile | null; canDelete: boolean; onClose: () => void }) {
  const now = new Date();
  const [name, setName] = useState(profile?.name ?? '');
  const [age, setAge] = useState(profile?.birthYear ? String(now.getFullYear() - profile.birthYear) : '');
  const [height, setHeight] = useState(profile?.heightCm ? String(profile.heightCm) : '');
  const ageN = parseInt(age, 10), heightN = parseInt(height, 10);
  const valid = name.trim().length > 0 && (!age || (ageN > 0 && ageN < 120)) && (!height || (heightN >= 50 && heightN <= 250));

  const save = async () => {
    const p: Profile = {
      id: profile?.id ?? uid(),
      name: name.trim(),
      birthYear: age ? birthYearFromAge(ageN, now) : undefined,
      heightCm: height ? heightN : undefined,
      createdAt: profile?.createdAt ?? Date.now(),
    };
    await db.profiles.put(p);
    if (!profile) await switchProfile(p.id);
    onClose();
  };
  const remove = async () => {
    if (!profile || !window.confirm(`Supprimer le profil « ${profile.name} » avec son historique, son planning et ses pesées ? Les séances créées restent.`)) return;
    await deleteProfile(profile.id);
    onClose();
  };

  return (
    <Sheet title={profile ? 'Modifier le profil' : 'Nouveau profil'} onClose={onClose}>
      <div className="form">
        <div className="field"><label htmlFor="pname">Prénom</label><input id="pname" type="text" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} autoFocus={!profile} /></div>
        <div className="field"><label htmlFor="page">Âge</label><input id="page" type="number" inputMode="numeric" min={1} max={119} value={age} onChange={(e) => setAge(e.target.value)} /></div>
        <div className="field"><label htmlFor="pheight">Taille (cm)</label><input id="pheight" type="number" inputMode="numeric" min={50} max={250} value={height} onChange={(e) => setHeight(e.target.value)} /></div>
      </div>
      <p className="hint">Le poids se suit par pesées, depuis le tableau de bord.</p>
      <button className="btn block" disabled={!valid} onClick={() => void save()}>Enregistrer</button>
      {profile && canDelete && <button className="btn block danger" onClick={() => void remove()}>Supprimer ce profil</button>}
    </Sheet>
  );
}

function WeightSheet({ profileId, last, onClose }: { profileId: string; last?: number; onClose: () => void }) {
  const [date, setDate] = useState(isoDate(new Date()));
  const [value, setValue] = useState(last ? String(last).replace('.', ',') : '');
  const n = parseFloat(value.replace(',', '.'));
  const valid = n >= 20 && n <= 400 && !!date;
  const save = async () => {
    // Une seule pesée par jour : la nouvelle remplace celle du même jour.
    const same = await db.weights.where('profileId').equals(profileId).filter((w) => w.date === date).first();
    await db.weights.put({ id: same?.id ?? uid(), profileId, date, kg: Math.round(n * 10) / 10 });
    onClose();
  };
  return (
    <Sheet title="Ajouter une pesée" onClose={onClose}>
      <div className="form">
        <div className="field"><label htmlFor="wdate">Date</label><input id="wdate" type="date" value={date} max={isoDate(new Date())} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="wkg">Poids (kg)</label><input id="wkg" type="text" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="70,5" /></div>
      </div>
      <button className="btn block" disabled={!valid} onClick={() => void save()}>Enregistrer</button>
    </Sheet>
  );
}
