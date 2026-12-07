import { changeWorkout } from '../data/actions';
import { useWorkouts } from '../data/hooks';
import type { Occurrence } from '../data/schedule';
import { estimateWorkout } from '../engine/phases';
import { fmtDuration } from '../lib/format';
import { Chip, Sheet } from './kit';

/** Choisir une autre séance pour une occurrence prévue (les autres dates d'une récurrence ne changent pas). */
export function ChangeWorkoutSheet({ occ, onClose }: { occ: Occurrence; onClose: () => void }) {
  const workouts = useWorkouts() ?? [];
  const pick = async (id: string) => {
    await changeWorkout(occ.sched, occ.date, id);
    onClose();
  };
  return (
    <Sheet title="Changer de séance" onClose={onClose}>
      {occ.sched.weekdays.length > 0 && <p className="hint">Seulement pour cette date : les autres jours de la récurrence ne changent pas.</p>}
      <div className="list">
        {workouts.map((w) => (
          <button key={w.id} className="item" onClick={() => void pick(w.id)} aria-current={w.id === occ.sched.workoutId}>
            <div className="item-main">
              <span className="item-title">{w.name}</span>
              <span className="item-sub">{fmtDuration(estimateWorkout(w))}</span>
            </div>
            {w.id === occ.sched.workoutId && <Chip tone="accent">Prévue</Chip>}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
