import { getSport } from '../data/sports';
import type { Goal, Profile, Targets, WeightGoal } from '../types';
import { round } from './util';

export const GOAL_LABEL: Record<Goal, string> = {
  sport: 'Play my sport better',
  muscle: 'Build muscle',
  fat: 'Lose fat',
  strength: 'Get stronger',
  general: 'General fitness',
};

export const ACTIVITY_LABEL = [
  'Mostly sitting (desk job, school)',
  'Lightly active (some walking)',
  'Active (on my feet most of the day)',
  'Very active (physical job or sport)',
];


/**
 * Typical physical activity level (PAL) of daily life outside training, by the activity question.
 * Training is added on top, so "lightly active" here means outside practice and the gym.
 */
const LIFE_PAL = [1.4, 1.5, 1.65, 1.85];
/** Average intensity of a gym session including rests (resistance training, 2024 Compendium). */
const GYM_MET = 4.5;

/** Schofield resting energy for ages 10-17, kcal per day (FAO/WHO/UNU 2004). */
export function restingYouth(sex: Profile['sex'], weightKg: number): number {
  return sex === 'male' ? 17.686 * weightKg + 658.2 : 13.384 * weightKg + 692.6;
}

/** Mifflin-St Jeor resting energy, kcal per day. */
export function bmr(p: Pick<Profile, 'sex' | 'age' | 'heightCm'>, weightKg: number): number {
  return 10 * weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
}

/** Whether this person is training for a sport (practices on top of the gym). */
export function isAthlete(p: Profile): boolean {
  return !!getSport(p.sport) && (p.sportSessions ?? 0) > 0;
}

/** Gain, keep or lose weight: set directly for athletes, otherwise read from the goal and goal weight. */
export function weightGoal(p: Profile, weightKg: number = p.startWeightKg): WeightGoal {
  if (p.weightGoal) return p.weightGoal;
  if (p.goal === 'muscle') return 'gain';
  if (p.goal === 'fat') return 'lose';
  if (p.targetWeightKg != null) {
    if (p.targetWeightKg - weightKg > 1) return 'gain';
    if (weightKg - p.targetWeightKg > 1) return 'lose';
  }
  return 'maintain';
}

/** The goal to use for pacing weight change (check-ins): athletes follow their weight goal. */
export function effectiveGoal(p: Profile, weightKg: number = p.startWeightKg): Goal {
  if (p.goal !== 'sport' && p.goal !== 'general' && p.goal !== 'strength') return p.goal;
  const w = weightGoal(p, weightKg);
  return w === 'gain' ? 'muscle' : w === 'lose' ? 'fat' : p.goal;
}

export interface EnergyBreakdown {
  method: 'youth' | 'adult';
  /** Physical activity level from daily life alone, and with gym and sport added. */
  lifePal: number;
  pal: number;
  gymKcal: number;
  sportKcal: number;
  maintenance: number;
  goal: WeightGoal;
  adjust: number;
  /** The lowest intake that keeps an athlete's energy availability healthy, if it applies. */
  floor: number | null;
  kcal: number;
}

/**
 * Daily energy needs, worked out in the open so the app can show it.
 * - Activity: daily life sets a base PAL; each week's gym sessions and sport practices add their own
 *   energy (MET minus rest, times hours, times body weight), spread over 7 days.
 * - Under 18s use the Schofield resting-energy equation that FAO/WHO/UNU recommend for 10-17 year olds,
 *   times PAL, plus a small allowance for growth. Adults use Mifflin-St Jeor times PAL.
 * - Gaining: a surplus of 10% (between 250 and 450 kcal); losing: 20% under (10% for under 18s).
 * - Athletes never go below the intake that keeps energy availability at 45 kcal per kg of fat-free
 *   mass (30 when losing), the line sports bodies use to protect health and growth.
 */
export function energy(p: Profile, weightKg: number = p.startWeightKg): EnergyBreakdown {
  const lifePal = LIFE_PAL[p.activity] ?? 1.5;
  const gymKcal = ((GYM_MET - 1) * weightKg * (p.days * (p.sessionMin / 60))) / 7;
  const sport = getSport(p.sport);
  const sportHours = sport ? ((p.sportSessions ?? 0) * (p.sportMinutes ?? sport.minutes)) / 60 : 0;
  const sportKcal = sport ? ((sport.met - 1) * weightKg * sportHours) / 7 : 0;
  const youth = p.age < 18;
  const method: EnergyBreakdown['method'] = youth ? 'youth' : 'adult';
  const rest = youth ? restingYouth(p.sex, weightKg) : bmr(p, weightKg);
  // Training adds to PAL as its energy divided by resting energy.
  const pal = lifePal + (gymKcal + sportKcal) / rest;
  const maintenance = rest * pal + (youth ? 25 : 0);
  const goal = weightGoal(p, weightKg);
  let adjust = 0;
  if (goal === 'gain') adjust = Math.min(450, Math.max(250, maintenance * 0.1));
  else if (goal === 'lose') adjust = -maintenance * (p.age < 18 ? 0.1 : 0.2);
  else adjust = maintenance * (p.goal === 'strength' ? 0.05 : 0);
  let floor: number | null = null;
  if (isAthlete(p)) {
    const ffm = weightKg * (p.sex === 'male' ? 0.85 : 0.75);
    floor = (goal === 'lose' ? 30 : 45) * ffm + gymKcal + sportKcal;
  }
  const minimum = p.sex === 'male' ? 1500 : 1200;
  const kcal = round(Math.max(minimum, floor ?? 0, maintenance + adjust), 10);
  return { method, lifePal, pal, gymKcal: Math.round(gymKcal), sportKcal: Math.round(sportKcal), maintenance: Math.round(maintenance), goal, adjust: Math.round(adjust), floor: floor == null ? null : Math.round(floor), kcal };
}

export function maintenance(p: Profile, weightKg: number): number {
  return energy(p, weightKg).maintenance;
}

export function calcTargets(p: Profile, weightKg: number = p.startWeightKg): Targets {
  const e = energy(p, weightKg);
  const kcal = e.kcal;
  const goal = e.goal;
  // Protein: 1.6-2.2 g/kg for athletes and lifters; highest when losing to keep muscle.
  const perKg = goal === 'lose' ? 2.2 : goal === 'gain' ? 2.0 : p.goal === 'general' ? 1.6 : 1.8;
  const protein = round(perKg * weightKg, 5);
  // Fat about 25% of calories (never under 0.8 g/kg); athletes who train a lot get more room for carbs.
  const trainingHoursPerDay = (p.days * p.sessionMin + (isAthlete(p) ? (p.sportSessions ?? 0) * (p.sportMinutes ?? getSport(p.sport)!.minutes) : 0)) / 60 / 7;
  const fatShare = trainingHoursPerDay >= 1.5 ? 0.22 : 0.25;
  const fat = round(Math.max(0.8 * weightKg, (kcal * fatShare) / 9), 5);
  const carbs = Math.max(0, round((kcal - protein * 4 - fat * 9) / 4, 5));
  return { kcal, protein, carbs, fat, waterMl: 2500 };
}

/**
 * Carb cycling: training days get `extraCarbs` more grams, and rest days give the same total back,
 * so the weekly average stays the same. With a workout every day there is no rest day to take from.
 */
export function dayTargets(base: Targets, extraCarbs: number, planDays: number, training: boolean): Targets {
  if (!extraCarbs) return base;
  const restDays = 7 - planDays;
  const shift = training ? extraCarbs : restDays > 0 ? -round((extraCarbs * planDays) / restDays, 5) : 0;
  const carbs = Math.max(0, base.carbs + shift);
  return { ...base, carbs, kcal: base.kcal + (carbs - base.carbs) * 4 };
}
