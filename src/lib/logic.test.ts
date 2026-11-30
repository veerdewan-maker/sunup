import { describe, expect, it } from 'vitest';
import { getExercise } from '../data/exercises';
import type { Profile, Session } from '../types';
import { available, equipmentFor, generatePlan } from './plan';
import { e1rm, sessionPRs, suggest } from './progression';
import { suggestKcalDelta } from './stats';
import { calcTargets, dayTargets } from './targets';
import { addDays, ymd } from './util';

const base: Profile = {
  goal: 'muscle', sex: 'male', age: 25, heightCm: 180, startWeightKg: 80, activity: 0, experience: '1to3',
  days: 4, sessionMin: 60, preset: 'gym', equipment: [], units: 'kg', createdAt: new Date().toISOString(),
};

describe('targets', () => {
  it('uses Mifflin-St Jeor times activity, with a 10% surplus for muscle', () => {
    const t = calcTargets(base);
    // BMR 1805; PAL 1.4 desk life + gym 4 x 60 min at 3.5 MET above rest (160 kcal/day) = 1.489; +10%
    expect(t.kcal).toBe(2960);
    expect(t.protein).toBe(160);
    expect(Math.abs(t.protein * 4 + t.carbs * 4 + t.fat * 9 - t.kcal)).toBeLessThan(40);
  });
  it('cuts 20% for fat loss but only 10% under 18', () => {
    const adult = calcTargets({ ...base, goal: 'fat' });
    const teen = calcTargets({ ...base, goal: 'fat', age: 16 });
    expect(adult.kcal).toBe(2150);
    expect(teen.kcal).toBeGreaterThan(adult.kcal * 1.1);
  });
  it('counts sport practices properly for a teen diver who is bulking', async () => {
    const { energy } = await import('./targets');
    const diver: Profile = { ...base, goal: 'sport', age: 16, heightCm: 175, startWeightKg: 59.9, targetWeightKg: 65.8, activity: 1, days: 3, sport: 'diving', sportSessions: 6, season: 'pre' };
    const e = energy(diver);
    expect(e.method).toBe('youth');
    expect(e.goal).toBe('gain');
    // Schofield 1717 x PAL (1.5 life + gym and 12 h of diving a week) + growth, then about +300 to gain.
    expect(e.maintenance).toBeGreaterThan(2850);
    expect(e.maintenance).toBeLessThan(3050);
    expect(e.kcal).toBeGreaterThan(3150);
    expect(e.kcal).toBeLessThan(3350);
    // More practice means more food; no goal weight means maintenance.
    expect(energy({ ...diver, sportSessions: 9 }).kcal).toBeGreaterThan(e.kcal);
    expect(energy({ ...diver, targetWeightKg: undefined }).goal).toBe('maintain');
    expect(energy({ ...diver, weightGoal: 'gain', targetWeightKg: undefined }).goal).toBe('gain');
    const t = calcTargets(diver);
    expect(t.protein).toBe(120);
    // Carbs land in the 6-10 g/kg range sports dietitians use for 1-3 hours of training a day.
    expect(t.carbs / 59.9).toBeGreaterThan(6);
    expect(t.carbs / 59.9).toBeLessThan(10);
  });
  it('never lets an athlete eat below a healthy energy availability, even when leaning out', async () => {
    const { energy } = await import('./targets');
    const swimmer: Profile = { ...base, sex: 'female', goal: 'sport', age: 16, heightCm: 165, startWeightKg: 55, activity: 0, days: 2, sport: 'swimming', sportSessions: 10, sportMinutes: 120, weightGoal: 'lose' };
    const e = energy(swimmer);
    expect(e.floor).not.toBeNull();
    expect(e.kcal).toBeGreaterThanOrEqual(e.floor! - 10);
    // 30 kcal per kg fat-free mass plus what training burns.
    expect(e.floor!).toBeCloseTo(30 * 55 * 0.75 + e.gymKcal + e.sportKcal, -1);
  });
});

describe('plan', () => {
  for (const days of [2, 3, 4, 5, 6]) {
    for (const preset of ['gym', 'dumbbells', 'bodyweight'] as const) {
      for (const sessionMin of [30, 60, 90]) {
        it(`${days} days, ${preset}, ${sessionMin} min`, () => {
          const p = { ...base, days, preset, sessionMin };
          const plan = generatePlan(p);
          expect(plan.days).toHaveLength(days);
          const want = sessionMin === 30 ? 4 : sessionMin === 60 ? 6 : 7;
          for (const d of plan.days) {
            expect(d.exercises.length).toBe(want);
            expect(new Set(d.exercises.map((e) => e.exId)).size).toBe(d.exercises.length);
            for (const e of d.exercises) expect(available(getExercise(e.exId), equipmentFor(p))).toBe(true);
          }
        });
      }
    }
  }
  it('home gym with only bands still fills every day', () => {
    const plan = generatePlan({ ...base, preset: 'home', equipment: ['band'], days: 6 });
    for (const d of plan.days) expect(d.exercises.length).toBe(6);
  });
  it('strength goal puts heavy low reps first', () => {
    const plan = generatePlan({ ...base, goal: 'strength' });
    expect(plan.days[0].exercises[0]).toMatchObject({ exId: 'bench-press', sets: 4, repMin: 3, repMax: 6 });
  });
});

function sess(id: string, daysAgo: number, reps: number[], weightKg: number): Session {
  const t = Date.now() - daysAgo * 86400000;
  return {
    id, date: addDays(ymd(), -daysAgo), startedAt: t, finishedAt: t + 3600000, name: 'x',
    exercises: [{ exId: 'bench-press', repMin: 8, repMax: 12, restSec: 90, sets: reps.map((r) => ({ weightKg, reps: r, done: true })) }],
  };
}
const rx = { sets: 3, repMin: 8, repMax: 12 };

describe('progression', () => {
  it('starts blank the first time', () => {
    const s = suggest('bench-press', rx, [], 'kg');
    expect(s.sets).toHaveLength(3);
    expect(s.sets[0]).toMatchObject({ weightKg: 0, reps: 8, done: false });
  });
  it('adds weight after hitting the top of the range on all sets', () => {
    const s = suggest('bench-press', rx, [sess('a', 2, [12, 12, 12], 60)], 'kg');
    expect(s.sets[0]).toMatchObject({ weightKg: 62.5, reps: 8 });
  });
  it('adds 5 lb in pound mode', () => {
    const s = suggest('bench-press', rx, [sess('a', 2, [12, 12, 12], 135 * 0.45359237)], 'lb');
    expect(s.sets[0].weightKg / 0.45359237).toBeCloseTo(140, 5);
  });
  it('keeps the weight when reps are short of the top', () => {
    const s = suggest('bench-press', rx, [sess('a', 2, [12, 10, 9], 60)], 'kg');
    expect(s.sets.map((x) => x.weightKg)).toEqual([60, 60, 60]);
    expect(s.sets.map((x) => x.reps)).toEqual([12, 10, 9]);
  });
  it('suggests a 10% deload after two misses in a row', () => {
    const s = suggest('bench-press', rx, [sess('a', 4, [8, 7, 6], 60), sess('b', 2, [7, 6, 6], 60)], 'kg');
    expect(s.sets[0].weightKg).toBe(54);
    expect(s.hint).toMatch(/lighter/);
  });
  const rated = (x: Session, effort: 1 | 2 | 3 | 4): Session => ({ ...x, exercises: x.exercises.map((e) => ({ ...e, effort })) });
  it('adds a double step when the top of the range felt easy', () => {
    const s = suggest('bench-press', rx, [rated(sess('a', 2, [12, 12, 12], 60), 1)], 'kg');
    expect(s.sets[0].weightKg).toBe(65);
    expect(s.hint).toMatch(/easy/);
  });
  it('holds the weight once when the top of the range felt like a max', () => {
    const s = suggest('bench-press', rx, [rated(sess('a', 2, [12, 12, 12], 60), 4)], 'kg');
    expect(s.sets.map((x) => x.weightKg)).toEqual([60, 60, 60]);
    expect(s.hint).toMatch(/once more/);
  });
  it('adds weight after a held session even if it still felt like a max', () => {
    const s = suggest('bench-press', rx, [rated(sess('a', 2, [12, 12, 12], 60), 4), rated(sess('b', 5, [12, 12, 12], 60), 4)], 'kg');
    expect(s.sets[0].weightKg).toBe(62.5);
  });
  it('finds personal records against earlier sessions only', () => {
    const old = sess('a', 4, [8, 8, 8], 60);
    const better = sess('b', 0, [8, 8, 8], 65);
    expect(sessionPRs(better, [old, better])).toHaveLength(1);
    expect(sessionPRs(old, [old])).toHaveLength(0);
    expect(e1rm(100, 1)).toBe(100);
  });
});

describe('check-in', () => {
  const today = ymd();
  const w = (daysAgo: number, kg: number) => ({ date: addDays(today, -daysAgo), kg });
  it('suggests fewer calories when fat loss has stalled', () => {
    const weights = [w(20, 80), w(18, 80), w(15, 80), w(5, 80), w(3, 80), w(0, 80)];
    expect(suggestKcalDelta('fat', weights, today)).toBe(-150);
  });
  it('leaves targets alone when on pace or without enough data', () => {
    const weights = [w(20, 80), w(18, 80), w(15, 80), w(5, 79.3), w(3, 79.2), w(0, 79.1)];
    expect(suggestKcalDelta('fat', weights, today)).toBe(0);
    expect(suggestKcalDelta('fat', [w(0, 80)], today)).toBe(0);
  });
});

describe('training-day carbs', () => {
  const t = { kcal: 2500, protein: 160, carbs: 300, fat: 70, waterMl: 2500 };
  it('adds carbs on training days and takes them back on rest days, keeping the week the same', () => {
    const train = dayTargets(t, 50, 4, true);
    const rest = dayTargets(t, 50, 4, false);
    expect(train.carbs).toBe(350);
    expect(train.kcal).toBe(2700);
    expect(rest.carbs).toBe(235);
    expect(Math.abs(4 * train.carbs + 3 * rest.carbs - 7 * t.carbs)).toBeLessThanOrEqual(15);
  });
  it('changes nothing when off, and never takes from rest days that do not exist', () => {
    expect(dayTargets(t, 0, 4, true)).toEqual(t);
    expect(dayTargets(t, 50, 7, false).carbs).toBe(300);
  });
});

describe('sport plans', () => {
  const athlete: Profile = { ...base, goal: 'sport', sport: 'diving', sportSessions: 6, season: 'pre', days: 3 };
  it('every preferred exercise in every sport exists', async () => {
    const { SPORTS } = await import('../data/sports');
    const missing = SPORTS.flatMap((sp) => sp.days.flatMap((d) => d.slots.flatMap((sl) => (sl.ids ?? []).filter((id) => getExercise(id).name === 'Unknown exercise'))));
    expect(missing).toEqual([]);
  });
  it('builds a diving plan with jumps, body-shape core, shoulder care and flexibility', () => {
    const plan = generatePlan(athlete);
    expect(plan.split).toMatch(/Diving/);
    expect(plan.days).toHaveLength(3);
    const ids = plan.days.flatMap((d) => d.exercises.map((e) => e.exId));
    expect(ids).toContain('cmj-arm-swing');
    expect(ids).toContain('hollow-hold');
    expect(ids).toContain('pike-stretch');
    const patterns = new Set(ids.map((id) => getExercise(id).pattern));
    for (const p of ['plyo', 'core', 'shoulder', 'mobility', 'rotate'] as const) expect(patterns.has(p)).toBe(true);
    // Each day opens with a jump while fresh.
    for (const d of plan.days) expect(getExercise(d.exercises[0].exId).pattern).toBe('plyo');
  });
  it('works for every sport, schedule and equipment without repeats in a day', async () => {
    const { SPORTS } = await import('../data/sports');
    for (const sp of SPORTS)
      for (const preset of ['gym', 'dumbbells', 'bodyweight'] as const)
        for (const days of [2, 3, 4, 6]) {
          const plan = generatePlan({ ...athlete, sport: sp.id, preset, days, sessionMin: 45 });
          expect(plan.days).toHaveLength(days);
          for (const d of plan.days) {
            expect(d.exercises.length).toBeGreaterThanOrEqual(4);
            expect(new Set(d.exercises.map((e) => e.exId)).size).toBe(d.exercises.length);
            for (const e of d.exercises) expect(available(getExercise(e.exId), equipmentFor({ preset, equipment: [] }))).toBe(true);
          }
        }
  });
  it('keeps jumps low-rep and cuts volume in season', () => {
    const pre = generatePlan(athlete);
    const inSeason = generatePlan({ ...athlete, season: 'in' });
    const jump = pre.days[0].exercises[0];
    expect(jump.repMax).toBeLessThanOrEqual(5);
    const sets = (pl: typeof pre) => pl.days.flatMap((d) => d.exercises).reduce((n, e) => n + e.sets, 0);
    expect(sets(inSeason)).toBeLessThan(sets(pre));
  });
  it('adds calories for practices', () => {
    const none = calcTargets({ ...athlete, sportSessions: 0 });
    const busy = calcTargets(athlete);
    expect(busy.kcal - none.kcal).toBeGreaterThan(250);
    expect(calcTargets({ ...base, goal: 'sport' }).kcal).toBeGreaterThan(0);
  });
  it('recommends fewer gym days in season and in busy weeks', async () => {
    const { recommendedDays } = await import('../data/sports');
    expect(recommendedDays(6, 'in')).toBe(2);
    expect(recommendedDays(2, 'off')).toBe(4);
    expect(recommendedDays(4, 'pre')).toBe(3);
  });
});

describe('training load and competitions', () => {
  it('adds gym and sport load per week and flags big jumps', async () => {
    const { weeklyLoad, loadChange, nextMeet } = await import('./stats');
    const { emptyState } = await import('../store');
    const today = ymd();
    const st = { ...emptyState(), profile: { ...base, sport: 'diving' as const } };
    const practice = (daysAgo: number, minutes: number, effort: number) => ({ id: String(daysAgo), date: addDays(today, -daysAgo), kind: 'practice' as const, minutes, effort });
    st.practices = [practice(7, 100, 5), practice(14, 100, 5), practice(21, 100, 5), practice(0, 120, 8)];
    const t0 = Date.now();
    st.sessions = [{ id: 'g', date: today, startedAt: t0 - 3600000, finishedAt: t0, name: 'x', exercises: [] }];
    const weeks = weeklyLoad(st, 4, today);
    expect(weeks[3].sport).toBe(960);
    expect(weeks[3].gym).toBe(360);
    expect(weeks[2].sport).toBe(500);
    expect(loadChange(weeks)!).toBeGreaterThan(1);
    st.meets = [{ id: 'm', date: addDays(today, 3), name: 'Regionals' }, { id: 'old', date: addDays(today, -3), name: 'Old' }];
    expect(nextMeet(st, today)).toMatchObject({ name: 'Regionals', days: 3 });
  });
});

describe('warm-ups, readiness and weekly recap', () => {
  it('ramps up to a heavy barbell set in loadable steps', async () => {
    const { warmups } = await import('./progression');
    const w = warmups(100, 'kg', true);
    expect(w.map((x) => x.weightKg)).toEqual([20, 40, 60, 80]);
    expect(w.map((x) => x.reps)).toEqual([10, 8, 5, 3]);
    expect(warmups(25, 'kg', true).map((x) => x.weightKg)).toEqual([20]);
    const lb = warmups(225 * 0.45359237, 'lb', true).map((x) => Math.round(x.weightKg / 0.45359237));
    expect(lb).toEqual([45, 90, 135, 180]);
    expect(warmups(0, 'kg', true)).toEqual([]);
    expect(warmups(65, 'kg', true).map((x) => x.weightKg)).toEqual([20, 40, 52.5]);
  });
  it('suggests a lighter workout on a low-readiness day and trims a set', async () => {
    const store = await import('../store');
    store.__setLoadedForTests({ ...store.emptyState(), profile: base, plan: generatePlan(base) });
    const today = ymd();
    store.setReadiness(today, { sleep: 1, soreness: 1, energy: 2 });
    expect(store.getState().readiness[today].light).toBe(true);
    store.setReadiness(today, { sleep: 3, soreness: 3, energy: 3 });
    expect(store.getState().readiness[today].light).toBe(false);
    store.setReadiness(today, { sleep: 1, soreness: 1, energy: 1, light: true });
    const plan = store.getState().plan!;
    store.startWorkout(plan.days[0].id);
    const a = store.getState().active!;
    expect(a.exercises[0].sets.length).toBe(plan.days[0].exercises[0].sets - 1);
    expect(a.exercises[0].hint).toMatch(/Lighter day/);
    store.discardWorkout();
  });
  it('sums up last week', async () => {
    const { weeklyRecap } = await import('./stats');
    const store = await import('../store');
    const { sessionPRs } = await import('./progression');
    const today = ymd();
    const lastMon = addDays(today, -((new Date().getDay() + 6) % 7) - 7);
    const st = { ...store.emptyState(), profile: { ...base, createdAt: addDays(today, -30) + 'T00:00:00Z' } };
    const at = (d: string) => new Date(d + 'T12:00:00').getTime();
    const mk = (id: string, d: string, w: number): Session => ({ id, date: d, startedAt: at(d), finishedAt: at(d) + 3600000, name: 'x', exercises: [{ exId: 'bench-press', repMin: 8, repMax: 12, restSec: 90, sets: [{ weightKg: w, reps: 8, done: true }] }] });
    st.sessions = [mk('a', addDays(lastMon, -3), 60), mk('b', lastMon, 65), mk('c', addDays(lastMon, 2), 60)];
    st.foodEntries = [{ id: 'f', date: lastMon, meal: 'lunch', name: 'x', qtyLabel: '', kcal: 1000, protein: 200, carbs: 0, fat: 0 }];
    const r = weeklyRecap(st, sessionPRs, today)!;
    expect(r.week).toBe(lastMon);
    expect(r.workouts).toBe(2);
    expect(r.prs).toBe(1);
    expect(r.proteinDays).toBe(1);
  });
});

describe('photo meal estimates', () => {
  it('tidies whatever Claude returns into safe numbers', async () => {
    const { cleanEstimate, estimatePrompt } = await import('./claude');
    const e = cleanEstimate({ items: [{ name: 'Rice', portion: '200 g', kcal: '260.4', protein: 5, carbs: 57, fat: 0.6 }, { name: '', kcal: -5 }, 'junk'], confidence: 'HIGH', note: 'ok' });
    expect(e.items).toHaveLength(1);
    expect(e.items[0]).toMatchObject({ name: 'Rice', kcal: 260, carbs: 57 });
    expect(e.confidence).toBe('high');
    expect(cleanEstimate(null)).toEqual({ items: [], confidence: 'medium', note: '' });
    expect(estimatePrompt('pasta with pesto', true, 'kg')).toMatch(/photo of the meal is attached[\s\S]*pasta with pesto[\s\S]*Reply with only JSON/);
  });
});

describe('meal planner', () => {
  it('splits the day across meals by size and keeps the totals', async () => {
    const { defaultSlots, slotTargets } = await import('./mealplan');
    const slots = defaultSlots(4);
    expect(slots.map((s) => s.logAs)).toEqual(['breakfast', 'lunch', 'snacks', 'dinner']);
    const per = slotTargets({ kcal: 2800, protein: 140, carbs: 380, fat: 80, waterMl: 0 }, slots);
    const sum = Object.values(per).reduce((a, x) => a + x.kcal, 0);
    expect(Math.abs(sum - 2800)).toBeLessThanOrEqual(30);
    expect(per.m4.kcal).toBeGreaterThan(per.m3.kcal * 2);
  });
  it('keeps only meals for the slots and days that were asked for', async () => {
    const { cleanPlan, defaultPrefs } = await import('./mealplan');
    const prefs = { ...defaultPrefs(), slots: defaultPrefs().slots.slice(0, 2) };
    const r = cleanPlan(
      { days: { '2026-12-01': [{ slotId: 'm2', name: 'Wrap', kcal: '600', protein: 40, ingredients: [{ item: 'Tortilla', amount: '1' }, { amount: 'x' }] }, { slotId: 'm1', name: 'Oats', kcal: 450 }, { slotId: 'zz', name: 'Extra' }], '1999-01-01': [{ name: 'Old' }] }, shopping: [{ item: 'Oats', amount: '500 g' }, {}] },
      prefs,
      ['2026-12-01'],
    );
    expect(Object.keys(r.days)).toEqual(['2026-12-01']);
    expect(r.days['2026-12-01'].map((m) => m.name)).toEqual(['Oats', 'Wrap']);
    expect(r.days['2026-12-01'][1].ingredients).toHaveLength(1);
    expect(r.shopping).toEqual([{ item: 'Oats', amount: '500 g', aisle: 'Other', done: false }]);
  });
  it('finds the next meal to eat today', async () => {
    const { defaultPrefs, nextPlannedMeal } = await import('./mealplan');
    const prefs = defaultPrefs();
    const meals = prefs.slots.map((s) => ({ slotId: s.id, name: s.name, why: '', prepMin: 0, appliances: [], ingredients: [], kcal: 1, protein: 0, carbs: 0, fat: 0 }));
    const at = (h: number, m = 0) => new Date(2026, 0, 1, h, m);
    expect(nextPlannedMeal(prefs, meals, at(11))!.meal.name).toBe('Lunch');
    expect(nextPlannedMeal(prefs, meals, at(13, 30))!.meal.name).toBe('Lunch');
    meals[1] = { ...meals[1], logged: true } as typeof meals[number];
    expect(nextPlannedMeal(prefs, meals, at(13, 30))!.meal.name).toBe('Snack');
  });
});

describe('form check and cooking from the fridge', () => {
  it('tidies a form check answer', async () => {
    const { cleanForm, formCheckPrompt } = await import('./formcheck');
    const r = cleanForm({ summary: 'Solid rep.', good: ['Depth', ''], fixes: [{ issue: 'Knees cave', cue: 'Spread the floor', why: 'x' }, { cue: 'no issue' }], safety: 'null', angle: '' });
    expect(r.fixes).toHaveLength(1);
    expect(r.good).toEqual(['Depth']);
    expect(r.safety).toBeNull();
    expect(cleanForm(undefined).summary).toMatch(/No summary/);
    expect(formCheckPrompt(getExercise('back-squat'), 4, 'back hurts', 'teen diver')).toMatch(/4 images are still frames[\s\S]*back hurts/);
  });
  it('asks for meals that fit what is left today and keeps at most 3', async () => {
    const { cleanFridge, defaultPrefs, fridgePrompt } = await import('./mealplan');
    const p = fridgePrompt({ prefs: defaultPrefs(), slot: defaultPrefs().slots[3], remaining: { kcal: 1400, protein: 70, carbs: 150, fat: 40 }, mealsLeft: 2, ingredients: 'eggs, rice', photos: 2, about: 'diver', units: 'kg' });
    expect(p).toMatch(/2 photos[\s\S]*eggs, rice[\s\S]*Dinner at 19:00[\s\S]*about 700 kcal and 35 g protein/);
    const r = cleanFridge({ seen: 'Eggs', meals: [{ name: 'A', kcal: 500, missing: ['milk', 7] }, { name: '' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] }, 'm4');
    expect(r.meals.map((m) => m.name)).toEqual(['A', 'B', 'C']);
    expect(r.meals[0].missing).toEqual(['milk', '7']);
  });
});

describe('coach', () => {
  it('sends a compact picture of the athlete and its tools change the app', async () => {
    const store = await import('../store');
    const { coachInstructions, coachTools } = await import('./coach');
    const prof = { ...base, sport: 'diving' as const, sportSessions: 6, season: 'pre' as const };
    store.__setLoadedForTests({ ...store.emptyState(), profile: prof, plan: generatePlan(prof) });
    const text = coachInstructions(store.getState());
    expect(text.length).toBeLessThan(8000);
    expect(text).toMatch(/"name":"Diving"/);
    const done: string[] = [];
    const tools = coachTools(store.getState, {
      logFood: (meal, name, m) => store.quickAdd(ymd(), meal, name, m),
      setLighter: () => undefined,
      addMeet: (d, n) => store.addMeet(d, n),
      logPractice: () => undefined,
      swap: (d, i, e) => store.swapPlanExercise(d, i, e),
    }, (w) => done.push(w));
    const byName = (n: string) => tools.find((t) => t.name === n)!;
    byName('log_food').execute({ name: 'Banana', meal: 'snacks', kcal: 105, protein: 1, carbs: 27, fat: 0 });
    expect(store.getState().foodEntries.at(-1)).toMatchObject({ name: 'Banana', kcal: 105 });
    const before = store.getState().plan!.days[0].exercises.map((e) => e.exId);
    const res = byName('swap_exercise').execute({ exercise: 'Front Squat' }) as string;
    expect(res).toMatch(/Swapped to/);
    expect(store.getState().plan!.days[0].exercises.map((e) => e.exId)).not.toEqual(before);
    expect(() => byName('add_competition').execute({ date: 'soon', name: 'X' })).toThrow();
    byName('add_competition').execute({ date: '2026-12-12', name: 'Regionals' });
    expect(store.getState().meets.at(-1)).toMatchObject({ name: 'Regionals' });
    expect(done).toHaveLength(3);
  });
});

describe('planning around meals already decided', () => {
  it('takes known meals off the day and shares the rest', async () => {
    const { aimsAround, defaultSlots, planPrompt, cleanPlan, defaultPrefs } = await import('./mealplan');
    const slots = defaultSlots(4);
    const t = { kcal: 3200, protein: 120, carbs: 500, fat: 80, waterMl: 0 };
    const { open, left } = aimsAround(t, slots, [{ slotId: 'm2', text: 'School pizza and milk', kcal: 900, protein: 35, carbs: 100, fat: 35 }]);
    expect(left.kcal).toBe(2300);
    expect(Object.keys(open)).toEqual(['m1', 'm3', 'm4']);
    expect(Math.abs(Object.values(open).reduce((a, x) => a + x.kcal, 0) - 2300)).toBeLessThanOrEqual(20);
    const prefs = defaultPrefs();
    const prompt = planPrompt(prefs, [{ date: '2026-12-01', label: 'Tue', targets: t, training: true, fixed: [{ slotId: 'm2', text: 'School pizza and milk' }] }], 'diver', 'lb');
    expect(prompt).toMatch(/m2: Lunch at 12:30 is ALREADY DECIDED: "School pizza and milk"[\s\S]*estimate them, then size the other meals/);
    const r = cleanPlan(
      { days: { '2026-12-01': [{ slotId: 'm1', name: 'Oats', kcal: 700 }, { slotId: 'm2', name: 'Pizza', kcal: 950, protein: 30 }, { slotId: 'm3', name: 'Yogurt', kcal: 300 }, { slotId: 'm4', name: 'Steak bowl', kcal: 1200 }] } },
      prefs,
      ['2026-12-01'],
      { '2026-12-01': [{ slotId: 'm2', text: 'School pizza and milk' }] },
    );
    const lunch = r.days['2026-12-01'][1];
    expect(lunch).toMatchObject({ name: 'School pizza and milk', fixed: true, kcal: 950 });
  });
});
