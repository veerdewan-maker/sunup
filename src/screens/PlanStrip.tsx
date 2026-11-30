import { toast } from '../components/ui';
import { nextPlannedMeal } from '../lib/mealplan';
import { ymd } from '../lib/util';
import { useNav } from '../nav';
import { logPlannedMeal, useStore } from '../store';
import { useClaudeSample } from './SnapMeal';
import { FridgeSheet } from './FridgeSheet';
import { useState } from 'react';

/** The next planned meal with a one-tap log, or a way into the meal planner. Only in the Claude app. */
export function PlanStrip({ date }: { date: string }) {
  const s = useStore();
  const nav = useNav();
  const claude = useClaudeSample();
  const [fridge, setFridge] = useState(false);
  if (!claude.text) return null;
  const fridgeBtn = date === ymd() && (
    <button className="btn small" onClick={() => setFridge(true)}>
      Cook with what I have
    </button>
  );
  const fridgeSheet = fridge && <FridgeSheet photos={claude.photos} maxPhotos={claude.maxPhotos} onClose={() => setFridge(false)} />;
  const plan = s.mealPlan;
  const meals = plan?.days[date];
  const next = date === ymd() ? nextPlannedMeal(plan?.prefs ?? null, meals) : null;
  if (!meals?.length) {
    return (
      <section className="card snap-cta">
        <div>
          <strong>Meal plan</strong>
          <div className="muted small">{plan?.prefs ? 'Nothing planned for this day yet.' : 'Tell Claude your kitchen, tastes and meal times, and it plans meals that hit your targets.'}</div>
        </div>
        <div className="btn-row wrap">
          <button className="btn small primary" onClick={() => nav.push({ name: 'mealPlan' })}>
            {plan?.prefs ? 'Plan' : 'Set up'}
          </button>
          {fridgeBtn}
        </div>
        {fridgeSheet}
      </section>
    );
  }
  const left = meals.filter((m) => !m.logged).length;
  return (
    <section className="card">
      <div className="card-head">
        <h2>{next ? `Next: ${next.slot.name} at ${next.slot.time}` : 'Meal plan'}</h2>
        <button className="link-btn" onClick={() => nav.push({ name: 'mealPlan' })}>
          Open plan
        </button>
      </div>
      {next ? (
        <>
          <p>
            <strong>{next.meal.name}</strong>
          </p>
          <p className="muted small">
            {next.meal.kcal} kcal · P {next.meal.protein} · C {next.meal.carbs} · F {next.meal.fat} · {next.meal.prepMin ? `${next.meal.prepMin} min` : 'no cooking'}
          </p>
          <div className="btn-row wrap">
            <button
              className="btn small primary"
              onClick={() => {
                const undo = logPlannedMeal(date, next.meal);
                toast(`Logged ${next.meal.name}`, { label: 'Undo', run: undo });
              }}
            >
              I ate this
            </button>
            {fridgeBtn}
          </div>
        </>
      ) : (
        <>
          <p className="muted small">{left === 0 ? 'Every planned meal is logged. Nice work.' : `${left} planned meal${left === 1 ? '' : 's'} not logged yet.`}</p>
          {fridgeBtn}
        </>
      )}
      {fridgeSheet}
    </section>
  );
}
