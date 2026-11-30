import { useState } from 'react';
import type { EnergyBreakdown } from '../lib/targets';
import type { Units } from '../types';

/** Shows how the calorie target is worked out, so athletes can see their sport is counted. */
export function EnergyExplainer({ e, units, weightKg }: { e: EnergyBreakdown; units: Units; weightKg: number }) {
  const [open, setOpen] = useState(false);
  const perKg = Math.round(e.kcal / weightKg);
  return (
    <div className="explain">
      <button className="link-btn" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? 'Hide how this is worked out' : 'How is this worked out?'}
      </button>
      {open && (
        <div className="explain-body">
          <div className="explain-row">
            <span>Daily life and growing</span>
            <span>{Math.round(e.maintenance - e.gymKcal - e.sportKcal)} kcal</span>
          </div>
          <div className="explain-row">
            <span>Gym sessions (weekly average)</span>
            <span>+{e.gymKcal}</span>
          </div>
          {e.sportKcal > 0 && (
            <div className="explain-row">
              <span>Sport practices (weekly average)</span>
              <span>+{e.sportKcal}</span>
            </div>
          )}
          <div className="explain-row strong">
            <span>To stay the same weight</span>
            <span>{e.maintenance} kcal</span>
          </div>
          {e.adjust !== 0 && (
            <div className="explain-row">
              <span>{e.goal === 'gain' ? 'Surplus to build muscle' : e.goal === 'lose' ? 'Deficit to lean out' : 'Strength buffer'}</span>
              <span>
                {e.adjust > 0 ? '+' : ''}
                {e.adjust}
              </span>
            </div>
          )}
          <div className="explain-row strong">
            <span>Your target</span>
            <span>
              {e.kcal} kcal ({units === 'lb' ? `${Math.round(e.kcal / (weightKg / 0.4536))} per lb` : `${perKg} per kg`})
            </span>
          </div>
          <p className="muted small">
            {e.method === 'youth'
              ? 'Because you are under 18, resting energy uses the Schofield equation recommended by FAO/WHO for teens, plus a little for growth. '
              : 'Resting energy uses the Mifflin-St Jeor equation. '}
            Your daily life sets an activity level, then each gym session and practice adds what it burns for your body weight, based on the 2024 Compendium of Physical Activities.
            {e.goal === 'gain' && ' Building muscle uses a surplus of about 10% (250 to 450 kcal), the range sports dietitians use for lean gains.'}
            {e.floor != null && ` As an athlete you never go below ${e.floor} kcal, which keeps enough energy for training, health and growth.`}
            {' '}These are starting estimates: the weekly check-in adjusts them from how your weight actually moves.
          </p>
        </div>
      )}
    </div>
  );
}
