import { EXERCISES, getExercise } from '../data/exercises';
import { getSport, SEASON_LABEL } from '../data/sports';
import { alternatives, equipmentFor } from './plan';
import { allTimeBests, doneSets } from './progression';
import { finished, loadChange, nextMeet, nextPlanDayIndex, totalsFor, weeklyLoad } from './stats';
import { GOAL_LABEL } from './targets';
import { addDays, daysBetween, ymd } from './util';
import type { AppState, Meal } from '../types';

/** A compact picture of the athlete for the coach, small enough to send with every message. */
export function overview(s: AppState, today = ymd()): Record<string, unknown> {
  const p = s.profile!;
  const sport = getSport(p.sport);
  const t = s.targets;
  const eaten = totalsFor(s.foodEntries, today);
  const r = s.readiness?.[today];
  const plan = s.plan;
  const next = plan?.days[nextPlanDayIndex(s)];
  const recent = finished(s.sessions)
    .slice(0, 5)
    .map((x) => ({
      date: x.date,
      name: x.name,
      lifts: x.exercises.slice(0, 6).map((e) => {
        const sets = doneSets(e);
        const top = sets.reduce((a, b) => (b.weightKg > a.weightKg ? b : a), sets[0]);
        return `${getExercise(e.exId).name} ${sets.length}x${top ? `${top.reps}${top.weightKg ? ` @${Math.round(top.weightKg)}kg` : ''}` : ''}${e.effort ? ` effort ${e.effort}/4` : ''}`;
      }),
    }));
  const meet = nextMeet(s, today);
  const weeks = weeklyLoad(s, 4, today);
  const week = addDays(today, -6);
  const days = new Set(s.foodEntries.filter((e) => e.date >= week && e.date < today).map((e) => e.date));
  const proteinDays = [...days].filter((d) => totalsFor(s.foodEntries, d).protein >= t.protein * 0.9).length;
  return {
    today,
    athlete: { age: p.age, sex: p.sex, weightKg: s.weights.length ? s.weights[s.weights.length - 1].kg : p.startWeightKg, goal: GOAL_LABEL[p.goal], experience: p.experience, units: p.units },
    sport: sport ? { name: sport.label, sessionsPerWeek: p.sportSessions, season: SEASON_LABEL[p.season ?? 'pre'], focus: sport.focus } : 'none',
    gymPlan: plan ? { split: plan.split, days: plan.days.map((d) => ({ name: d.name, exercises: d.exercises.map((e) => getExercise(e.exId).name) })), nextWorkout: next?.name } : null,
    recentWorkouts: recent,
    personalBests: allTimeBests(s.sessions).slice(0, 5).map((b) => `${getExercise(b.exId).name} ${Math.round(b.weightKg)}kg x${b.reps}`),
    practicesLast7Days: (s.practices ?? []).filter((x) => daysBetween(x.date, today) < 7).map((x) => `${x.date} ${x.kind} ${x.minutes}min effort ${x.effort}/10`),
    nextCompetition: meet ? `${meet.name} in ${meet.days} days (${meet.date})` : null,
    trainingLoadChange: (() => {
      const c = loadChange(weeks);
      return c == null ? null : `${Math.round(c * 100)}% vs recent weeks`;
    })(),
    readinessToday: r ? { sleep: r.sleep, soreness: r.soreness, energy: r.energy, scale: '1 bad to 3 good', lighterWorkout: r.light } : null,
    nutritionToday: { targets: { kcal: t.kcal, protein: t.protein, carbs: t.carbs, fat: t.fat }, eaten: { kcal: Math.round(eaten.kcal), protein: Math.round(eaten.protein), carbs: Math.round(eaten.carbs), fat: Math.round(eaten.fat) } },
    proteinTargetHitLast7Days: `${proteinDays} of ${days.size} logged days`,
    mealPlanToday: (s.mealPlan?.days[today] ?? []).map((m) => `${m.name}${m.logged ? ' (eaten)' : ''}`),
    formNotes: (s.formChecks ?? []).slice(-3).map((f) => `${f.date} ${getExercise(f.exId).name}: ${f.fixes.map((x) => x.cue).join('; ') || 'good'}`),
  };
}

export function coachInstructions(s: AppState): string {
  return [
    'You are Sunup Coach, a friendly, straight-talking strength coach and sports dietitian inside a training app for a young athlete.',
    'Answer in plain, short sentences a teenager would read on a phone: lead with the answer, then at most a few bullet points. No headings, no tables.',
    'Use the athlete data below; do not invent numbers that are not there. Be specific to their sport and season.',
    'When they ask you to change something in the app (log food, make today lighter, swap an exercise, add a competition, log a practice), use the tools, then say in one line what you changed.',
    'Never diagnose injuries or give medical advice: for pain that is sharp, lasting or swelling, tell them to stop and see a physio, doctor or their coach. Never suggest extreme diets, cutting weight fast, or supplements beyond basics like protein powder and creatine, and suggest checking with a parent or doctor for those.',
    'Athlete data (JSON):',
    JSON.stringify(overview(s)),
  ].join('\n');
}

export const SUGGESTIONS = [
  'Build my plan for competition day',
  'What should I eat before practice?',
  "My shoulders are sore. Adjust today's workout",
  'Why am I not hitting my protein?',
];

const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snacks'];

export interface CoachActions {
  logFood: (meal: Meal, name: string, m: { kcal: number; protein: number; carbs: number; fat: number }) => void;
  setLighter: (on: boolean) => void;
  addMeet: (date: string, name: string) => void;
  logPractice: (kind: 'practice' | 'game', minutes: number, effort: number) => void;
  swap: (dayId: string, index: number, exId: string) => void;
}

/** The app functions the coach may call. Each returns a short result Claude reads, and reports what it changed. */
export function coachTools(getState: () => AppState, act: CoachActions, done: (what: string) => void) {
  const n = (v: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(v) || 0)));
  return [
    {
      name: 'log_food',
      description: 'Log something the athlete ate today in their food diary. Estimate the numbers if they did not give them.',
      inputSchema: {
        type: 'object',
        properties: { name: { type: 'string' }, meal: { type: 'string', enum: MEALS }, kcal: { type: 'number' }, protein: { type: 'number' }, carbs: { type: 'number' }, fat: { type: 'number' } },
        required: ['name', 'meal', 'kcal'],
      },
      execute: (i: Record<string, unknown>) => {
        const meal = MEALS.includes(i.meal as Meal) ? (i.meal as Meal) : 'snacks';
        const name = String(i.name ?? 'Food').slice(0, 80);
        const m = { kcal: n(i.kcal, 0, 3000), protein: n(i.protein, 0, 300), carbs: n(i.carbs, 0, 500), fat: n(i.fat, 0, 300) };
        act.logFood(meal, name, m);
        done(`Logged ${name} (${m.kcal} kcal) to ${meal}`);
        return 'Logged.';
      },
    },
    {
      name: 'make_today_lighter',
      description: "Turn today's lighter-workout setting on or off (one set fewer per exercise in the next workout started today).",
      inputSchema: { type: 'object', properties: { lighter: { type: 'boolean' } }, required: ['lighter'] },
      execute: (i: Record<string, unknown>) => {
        const on = i.lighter !== false;
        act.setLighter(on);
        done(on ? "Made today's workout lighter" : "Set today's workout back to normal");
        return 'Done.';
      },
    },
    {
      name: 'swap_exercise',
      description: 'Swap one exercise in the gym plan for an alternative that suits the athlete (for example because something is sore or the equipment is busy). Returns the new exercise.',
      inputSchema: { type: 'object', properties: { day: { type: 'string', description: 'Plan day name' }, exercise: { type: 'string', description: 'Exercise name to replace' }, prefer: { type: 'string', description: 'Optional name of the exercise to use instead' } }, required: ['exercise'] },
      execute: (i: Record<string, unknown>) => {
        const s = getState();
        const want = String(i.exercise ?? '').toLowerCase();
        const days = s.plan?.days ?? [];
        const day = days.find((d) => d.name.toLowerCase() === String(i.day ?? '').toLowerCase() && d.exercises.some((e) => getExercise(e.exId).name.toLowerCase().includes(want))) ?? days.find((d) => d.exercises.some((e) => getExercise(e.exId).name.toLowerCase().includes(want)));
        if (!day) throw new Error(`No exercise called "${i.exercise}" in the plan.`);
        const index = day.exercises.findIndex((e) => getExercise(e.exId).name.toLowerCase().includes(want));
        const from = day.exercises[index].exId;
        const options = alternatives(from, equipmentFor(s.profile!), day.exercises.map((e) => e.exId));
        const pref = String(i.prefer ?? '').toLowerCase();
        const pick = (pref && (options.find((o) => o.name.toLowerCase().includes(pref)) ?? EXERCISES.find((o) => o.name.toLowerCase() === pref && options.includes(o)))) || options[0];
        if (!pick) throw new Error('No alternative fits their equipment.');
        act.swap(day.id, index, pick.id);
        done(`Swapped ${getExercise(from).name} for ${pick.name} on ${day.name}`);
        return `Swapped to ${pick.name}. Other options were: ${options.slice(1, 4).map((o) => o.name).join(', ') || 'none'}.`;
      },
    },
    {
      name: 'add_competition',
      description: 'Add a competition (meet, match or race) to their calendar so the app can plan tapering.',
      inputSchema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD' }, name: { type: 'string' } }, required: ['date', 'name'] },
      execute: (i: Record<string, unknown>) => {
        const date = String(i.date ?? '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date must be YYYY-MM-DD.');
        const name = String(i.name ?? 'Competition').slice(0, 60);
        act.addMeet(date, name);
        done(`Added ${name} on ${date}`);
        return 'Added.';
      },
    },
    {
      name: 'log_practice',
      description: 'Log a sport practice or competition they did today, with its length and how hard it was (0 to 10).',
      inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['practice', 'game'] }, minutes: { type: 'number' }, effort: { type: 'number' } }, required: ['minutes', 'effort'] },
      execute: (i: Record<string, unknown>) => {
        const kind = i.kind === 'game' ? 'game' : 'practice';
        const minutes = n(i.minutes, 5, 600);
        const effort = n(i.effort, 1, 10);
        act.logPractice(kind, minutes, effort);
        done(`Logged a ${minutes}-minute ${kind === 'game' ? 'competition' : 'practice'} at effort ${effort}/10`);
        return 'Logged.';
      },
    },
  ];
}
