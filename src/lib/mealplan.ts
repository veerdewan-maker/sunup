import type { FixedMeal, Meal, MealPrefs, MealSize, MealSlot, PlannedMeal, ShoppingItem, Targets } from '../types';

export const APPLIANCES = ['Oven', 'Stovetop', 'Microwave', 'Air fryer', 'Grill', 'Slow cooker', 'Pressure cooker', 'Rice cooker', 'Blender', 'Toaster', 'Kettle'];

const SIZE_WEIGHT: Record<MealSize, number> = { small: 0.55, medium: 1, large: 1.4 };

function logAsFor(time: string, size: MealSize): Meal {
  const h = Number(time.slice(0, 2));
  if (size === 'small' && !(h < 10)) return 'snacks';
  if (h < 11) return 'breakfast';
  if (h < 15) return 'lunch';
  if (h < 17) return 'snacks';
  return 'dinner';
}

/** A sensible starting day for a given number of meals. */
export function defaultSlots(n: number): MealSlot[] {
  const presets: Record<number, [string, string, MealSize, number][]> = {
    2: [['Brunch', '10:30', 'large', 20], ['Dinner', '18:30', 'large', 30]],
    3: [['Breakfast', '07:30', 'medium', 10], ['Lunch', '12:30', 'medium', 15], ['Dinner', '18:30', 'large', 30]],
    4: [['Breakfast', '07:30', 'medium', 10], ['Lunch', '12:30', 'medium', 15], ['Snack', '16:00', 'small', 0], ['Dinner', '19:00', 'large', 30]],
    5: [['Breakfast', '07:00', 'medium', 10], ['Snack', '10:00', 'small', 0], ['Lunch', '12:30', 'medium', 15], ['Snack', '16:00', 'small', 0], ['Dinner', '19:00', 'large', 30]],
    6: [['Breakfast', '07:00', 'medium', 10], ['Snack', '09:30', 'small', 0], ['Lunch', '12:30', 'medium', 15], ['Snack', '15:30', 'small', 0], ['Dinner', '18:30', 'large', 30], ['Evening snack', '21:00', 'small', 0]],
  };
  const list = presets[Math.min(6, Math.max(2, n))];
  return list.map(([name, time, size, cookMin], i) => ({ id: `m${i + 1}`, name, time, size, cookMin, logAs: logAsFor(time, size) }));
}

export function defaultPrefs(): MealPrefs {
  return { appliances: ['Stovetop', 'Oven', 'Microwave'], likes: '', dislikes: '', avoid: '', slots: defaultSlots(4), leftovers: true, budget: 'normal' };
}

/** Re-derives the diary meal after a time or size change. */
export function withLogAs(slot: MealSlot): MealSlot {
  return { ...slot, logAs: logAsFor(slot.time, slot.size) };
}

/** Splits a day's targets across the meals by their size. */
export function slotTargets(t: Targets, slots: MealSlot[]): Record<string, { kcal: number; protein: number; carbs: number; fat: number }> {
  const total = slots.reduce((a, s) => a + SIZE_WEIGHT[s.size], 0) || 1;
  return Object.fromEntries(
    slots.map((s) => {
      const k = SIZE_WEIGHT[s.size] / total;
      return [s.id, { kcal: Math.round((t.kcal * k) / 10) * 10, protein: Math.round(t.protein * k), carbs: Math.round(t.carbs * k), fat: Math.round(t.fat * k) }];
    }),
  );
}

export interface PlanDayInput {
  date: string;
  label: string;
  targets: Targets;
  training: boolean;
  fixed?: FixedMeal[];
}

const known = (f: FixedMeal) => f.kcal != null && f.kcal > 0;

/**
 * Per-meal aims for a day, planned around meals already fixed: what fixed meals with known numbers use
 * is taken off the day first, and the rest is shared between the open meals by size.
 */
export function aimsAround(t: Targets, slots: MealSlot[], fixed: FixedMeal[] = []) {
  const fixedIds = new Set(fixed.map((f) => f.slotId));
  const all = slotTargets(t, slots);
  // A fixed meal without numbers is assumed to use its usual share until Claude estimates it.
  const used = fixed.reduce(
    (a, f) => {
      const x = known(f) ? { kcal: f.kcal!, protein: f.protein ?? 0, carbs: f.carbs ?? 0, fat: f.fat ?? 0 } : all[f.slotId] ?? { kcal: 0, protein: 0, carbs: 0, fat: 0 };
      return { kcal: a.kcal + x.kcal, protein: a.protein + x.protein, carbs: a.carbs + x.carbs, fat: a.fat + x.fat };
    },
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  );
  const open = slots.filter((s) => !fixedIds.has(s.id));
  const left = { ...t, kcal: Math.max(0, t.kcal - used.kcal), protein: Math.max(0, t.protein - used.protein), carbs: Math.max(0, t.carbs - used.carbs), fat: Math.max(0, t.fat - used.fat) };
  return { open: slotTargets(left, open), left };
}

function slotLines(prefs: MealPrefs, t: Targets, fixed: FixedMeal[] = []): string {
  const { open } = aimsAround(t, prefs.slots, fixed);
  return prefs.slots
    .map((s) => {
      const f = fixed.find((x) => x.slotId === s.id);
      if (f) {
        const nums = known(f)
          ? `${f.kcal} kcal, ${f.protein ?? '?'} g protein, ${f.carbs ?? '?'} g carbs, ${f.fat ?? '?'} g fat (their numbers, use them as given)`
          : 'estimate its nutrition yourself';
        return `  - ${s.id}: ${s.name} at ${s.time} is ALREADY DECIDED: "${f.text.slice(0, 160)}". Return it as this meal with name set to what they wrote and no ingredients; ${nums}.`;
      }
      const x = open[s.id];
      return `  - ${s.id}: ${s.name} at ${s.time}, ${s.size}, ${s.cookMin ? `up to ${s.cookMin} min cooking` : 'no cooking (ready to eat or assemble)'}; aim ${x.kcal} kcal, ${x.protein} g protein, ${x.carbs} g carbs, ${x.fat} g fat`;
    })
    .join('\n');
}

function profileLines(prefs: MealPrefs, about: string): string {
  return [
    `About the athlete: ${about}`,
    `Kitchen: ${prefs.appliances.length ? prefs.appliances.join(', ') : 'no appliances, so no cooking at all'}. Only use these.`,
    prefs.likes.trim() ? `Likes: ${prefs.likes.trim().slice(0, 400)}` : '',
    prefs.dislikes.trim() ? `Dislikes (avoid): ${prefs.dislikes.trim().slice(0, 400)}` : '',
    prefs.avoid.trim() ? `NEVER include (allergies or never eats): ${prefs.avoid.trim().slice(0, 300)}` : '',
    `Budget: ${prefs.budget === 'low' ? 'tight, use cheap staples' : prefs.budget === 'any' ? 'not a concern' : 'normal supermarket food'}.`,
    prefs.leftovers ? 'Cooking once for two meals is welcome: a dinner can become the next day\'s lunch, and say so in why.' : 'Avoid repeating a dish within the plan.',
  ]
    .filter(Boolean)
    .join('\n');
}

const MEAL_SHAPE =
  '{"slotId":"m1","name":"Greek yogurt, berries and granola","why":"Fast carbs and protein before morning practice.","prepMin":5,"appliances":[],"ingredients":[{"item":"Greek yogurt","amount":"250 g"}],"kcal":520,"protein":32,"carbs":70,"fat":12}';

export function planPrompt(prefs: MealPrefs, days: PlanDayInput[], about: string, units: 'kg' | 'lb'): string {
  return [
    'You are a sports dietitian planning meals for a young athlete. Plan real, tasty, simple meals they will actually want to eat.',
    profileLines(prefs, about),
    `Write ingredient amounts in ${units === 'lb' ? 'US kitchen units (cups, oz, tbsp, pieces)' : 'grams, ml or pieces'}.`,
    'Plan these days. Each meal should land within about 10% of its calorie aim and close to its protein. Respect each meal\'s cooking time and its time of day (lighter, easy-to-digest carbs in the 1 to 3 hours before training; protein and carbs after).',
    ...days.map(
      (d) =>
        `Day ${d.date} (${d.label}, ${d.training ? 'training day' : 'rest day'}; whole day ${d.targets.kcal} kcal, ${d.targets.protein} g protein, ${d.targets.carbs} g carbs, ${d.targets.fat} g fat):\n${slotLines(prefs, d.targets, d.fixed)}` +
        (d.fixed?.some((f) => !known(f)) ? '\n  Some decided meals have no numbers: estimate them, then size the other meals so the whole day still lands on its totals.' : ''),
    ),
    'Also write one combined shopping list for every ingredient across all days, with summed amounts, grouped by supermarket aisle (Produce, Meat & fish, Dairy & eggs, Bakery, Pantry, Frozen, Other).',
    'Reply with only JSON in this shape:',
    `{"days":{"YYYY-MM-DD":[${MEAL_SHAPE}]},"shopping":[{"item":"Greek yogurt","amount":"1 kg","aisle":"Dairy & eggs"}]}`,
    'Include every meal slot listed for every day, in order, including decided ones. Leave decided meals out of the shopping list. Numbers are whole numbers. why is one short sentence.',
  ].join('\n\n');
}

export function swapPrompt(prefs: MealPrefs, date: string, slotId: string, t: Targets, current: string, others: string[], wish: string, about: string, units: 'kg' | 'lb'): string {
  const slot = prefs.slots.find((s) => s.id === slotId)!;
  const per = slotTargets(t, prefs.slots)[slotId];
  return [
    'You are a sports dietitian. Suggest ONE different meal to replace a planned one.',
    profileLines(prefs, about),
    `Meal: ${slot.name} at ${slot.time} on ${date}, ${slot.size}, ${slot.cookMin ? `up to ${slot.cookMin} min cooking` : 'no cooking'}; aim ${per.kcal} kcal, ${per.protein} g protein, ${per.carbs} g carbs, ${per.fat} g fat.`,
    `Replace: "${current}". Not the same as any of: ${others.join('; ') || 'none'}.`,
    wish.trim() ? `They asked for: """${wish.trim().slice(0, 200)}"""` : '',
    `Ingredient amounts in ${units === 'lb' ? 'US kitchen units' : 'grams, ml or pieces'}.`,
    `Reply with only JSON: ${MEAL_SHAPE.replace('"m1"', `"${slotId}"`)}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function recipePrompt(m: PlannedMeal, appliances: string[]): string {
  return [
    `Write a short, clear recipe for "${m.name}" for a teenager cooking on their own.`,
    `Ingredients: ${m.ingredients.map((i) => `${i.amount} ${i.item}`).join(', ')}.`,
    `Use only: ${appliances.join(', ') || 'no appliances'}. It should take about ${m.prepMin} minutes.`,
    'Reply with only JSON: {"steps":["Heat the air fryer to 200 C.","..."]}. 3 to 8 steps, each one sentence, with times and temperatures where they matter.',
  ].join('\n');
}

const num = (v: unknown) => {
  const x = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(x) && x >= 0 ? Math.round(x) : 0;
};
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

export function cleanMeal(raw: unknown, slotId: string): PlannedMeal | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  const name = str(o.name, 90);
  if (!name) return null;
  return {
    slotId,
    name,
    why: str(o.why, 200),
    prepMin: num(o.prepMin),
    appliances: (Array.isArray(o.appliances) ? o.appliances : []).map((a) => str(a, 30)).filter(Boolean).slice(0, 4),
    ingredients: (Array.isArray(o.ingredients) ? o.ingredients : [])
      .map((i) => {
        const x = (i ?? {}) as Record<string, unknown>;
        return { item: str(x.item, 60), amount: str(x.amount, 30) };
      })
      .filter((i) => i.item)
      .slice(0, 15),
    kcal: num(o.kcal),
    protein: num(o.protein),
    carbs: num(o.carbs),
    fat: num(o.fat),
  };
}

/** Checks Claude's plan against the slots asked for, keeping only meals for known slots and dates. */
export function cleanPlan(raw: unknown, prefs: MealPrefs, dates: string[], fixed: Record<string, FixedMeal[]> = {}): { days: Record<string, PlannedMeal[]>; shopping: ShoppingItem[] } {
  const r = (raw ?? {}) as { days?: Record<string, unknown>; shopping?: unknown };
  const days: Record<string, PlannedMeal[]> = {};
  for (const date of dates) {
    const list = Array.isArray(r.days?.[date]) ? (r.days![date] as unknown[]) : [];
    const meals: PlannedMeal[] = [];
    for (const slot of prefs.slots) {
      const found = list.find((m) => (m as { slotId?: unknown })?.slotId === slot.id) ?? list[prefs.slots.indexOf(slot)];
      const f = fixed[date]?.find((x) => x.slotId === slot.id);
      const meal = cleanMeal(found, slot.id) ?? (f ? cleanMeal({ name: f.text }, slot.id) : null);
      if (meal && f) {
        // Their own meal: keep their words and any numbers they gave.
        meals.push({
          ...meal,
          name: f.text.slice(0, 90),
          fixed: true,
          ingredients: [],
          ...(known(f) ? { kcal: Math.round(f.kcal!), protein: Math.round(f.protein ?? meal.protein), carbs: Math.round(f.carbs ?? meal.carbs), fat: Math.round(f.fat ?? meal.fat) } : {}),
        });
      } else if (meal) meals.push(meal);
    }
    if (meals.length) days[date] = meals;
  }
  const shopping = (Array.isArray(r.shopping) ? r.shopping : [])
    .map((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      return { item: str(o.item, 60), amount: str(o.amount, 30), aisle: str(o.aisle, 30) || 'Other', done: false };
    })
    .filter((x) => x.item)
    .slice(0, 80);
  return { days, shopping };
}

export function dayTotals(meals: PlannedMeal[]) {
  return meals.reduce((a, m) => ({ kcal: a.kcal + m.kcal, protein: a.protein + m.protein, carbs: a.carbs + m.carbs, fat: a.fat + m.fat }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
}

/** The next planned meal today that hasn't been logged, by clock time. */
export function nextPlannedMeal(prefs: MealPrefs | null, meals: PlannedMeal[] | undefined, now = new Date()): { meal: PlannedMeal; slot: MealSlot } | null {
  if (!prefs || !meals?.length) return null;
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const open = prefs.slots
    .map((slot) => ({ slot, meal: meals.find((m) => m.slotId === slot.id) }))
    .filter((x): x is { slot: MealSlot; meal: PlannedMeal } => !!x.meal && !x.meal.logged);
  if (!open.length) return null;
  // The meal whose time is closest ahead, or the latest one that is overdue by less than 2 hours.
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const n = mins(hm);
  return open.find((x) => mins(x.slot.time) >= n - 120) ?? open[open.length - 1];
}

export interface Remaining {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** The meal slot nearest ahead of now, used when cooking from what's in the fridge. */
export function slotForNow(prefs: MealPrefs | null, now = new Date()): MealSlot | null {
  if (!prefs?.slots.length) return null;
  const n = now.getHours() * 60 + now.getMinutes();
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return prefs.slots.find((s) => mins(s.time) >= n - 90) ?? prefs.slots[prefs.slots.length - 1];
}

export function fridgePrompt(opts: { prefs: MealPrefs | null; slot: MealSlot | null; remaining: Remaining; mealsLeft: number; ingredients: string; photos: number; about: string; units: 'kg' | 'lb' }): string {
  const { prefs, slot, remaining, mealsLeft, ingredients, photos, about, units } = opts;
  const share = Math.max(1, mealsLeft);
  const aim = {
    kcal: Math.max(150, Math.round(remaining.kcal / share / 10) * 10),
    protein: Math.max(10, Math.round(remaining.protein / share)),
  };
  return [
    'You are a sports dietitian helping a young athlete cook with what they already have at home.',
    prefs ? profileLines(prefs, about) : `About the athlete: ${about}. Assume a normal home kitchen.`,
    photos ? `${photos === 1 ? 'A photo' : `${photos} photos`} of their fridge, pantry or counter ${photos === 1 ? 'is' : 'are'} attached. Identify the foods you can see.` : '',
    ingredients.trim() ? `They also say they have: """${ingredients.trim().slice(0, 500)}"""` : '',
    slot ? `This is for ${slot.name} at ${slot.time}, ${slot.cookMin ? `with up to ${slot.cookMin} minutes to cook` : 'with no cooking'}.` : 'This is for their next meal.',
    `Left today: ${Math.max(0, remaining.kcal)} kcal, ${Math.max(0, remaining.protein)} g protein, ${Math.max(0, remaining.carbs)} g carbs, ${Math.max(0, remaining.fat)} g fat over about ${share} more meal${share === 1 ? '' : 's'}. Aim this meal at about ${aim.kcal} kcal and ${aim.protein} g protein.`,
    'Suggest 3 different meals made MOSTLY from what they have. Basic staples (oil, salt, spices, water) are fine. List anything extra they would need in missing (keep it to 2 items or fewer per meal).',
    `Ingredient amounts in ${units === 'lb' ? 'US kitchen units' : 'grams, ml or pieces'}.`,
    'Reply with only JSON:',
    '{"seen":"Eggs, spinach, cooked rice, cheddar, tortillas","meals":[{"name":"Spinach and cheese egg fried rice","why":"Uses your leftover rice and gives 35 g protein.","prepMin":12,"appliances":["Stovetop"],"ingredients":[{"item":"Eggs","amount":"3"}],"kcal":620,"protein":35,"carbs":60,"fat":24,"missing":[]}]}',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function cleanFridge(raw: unknown, slotId: string): { seen: string; meals: (PlannedMeal & { missing: string[] })[] } {
  const r = (raw ?? {}) as { seen?: unknown; meals?: unknown };
  const meals = (Array.isArray(r.meals) ? r.meals : [])
    .map((m) => {
      const meal = cleanMeal(m, slotId);
      if (!meal) return null;
      const miss = (m as { missing?: unknown })?.missing;
      return { ...meal, missing: (Array.isArray(miss) ? miss : []).map((x) => String(x).slice(0, 40)).filter(Boolean).slice(0, 3) };
    })
    .filter((m): m is PlannedMeal & { missing: string[] } => !!m)
    .slice(0, 3);
  return { seen: String(r.seen ?? '').trim().slice(0, 300), meals };
}
