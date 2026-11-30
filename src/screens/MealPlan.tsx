import { useRef, useState } from 'react';
import { Chips, Empty, NumField, Page, Sheet, toast } from '../components/ui';
import { getSport } from '../data/sports';
import { errorText, getSample } from '../lib/claude';
import { APPLIANCES, cleanMeal, cleanPlan, dayTotals, defaultPrefs, defaultSlots, planPrompt, recipePrompt, slotTargets, swapPrompt, withLogAs, type PlanDayInput } from '../lib/mealplan';
import { GOAL_LABEL } from '../lib/targets';
import { addDays, niceDate, ymd } from '../lib/util';
import { useNav } from '../nav';
import { getState, isTrainingDay, logPlannedMeal, removeFixedMeal, savePlannedDays, setFixedMeal, setMealPrefs, targetsFor, toggleShopping, updatePlannedMeal, useStore } from '../store';
import type { AppState, MealPrefs, MealSize, MealSlot, PlannedMeal } from '../types';
import { useClaudeSample } from './SnapMeal';

function aboutAthlete(s: AppState): string {
  const p = s.profile!;
  const sport = getSport(p.sport);
  return [
    `${p.age} years old, ${p.sex}`,
    sport ? `${sport.label}, ${p.sportSessions ?? 0} sessions a week` : 'no sport',
    `goal: ${GOAL_LABEL[p.goal].toLowerCase()}`,
  ].join('; ');
}

function PrefsForm({ initial, onSave }: { initial: MealPrefs; onSave: (p: MealPrefs) => void }) {
  const [p, setP] = useState<MealPrefs>(initial);
  const setSlot = (i: number, patch: Partial<MealSlot>) => setP({ ...p, slots: p.slots.map((s, k) => (k === i ? withLogAs({ ...s, ...patch }) : s)) });
  return (
    <>
      <section className="card">
        <h2>Your kitchen</h2>
        <p className="muted small">Tick everything you can cook with. Meals only use these.</p>
        <div className="chips wrap">
          {APPLIANCES.map((a) => {
            const on = p.appliances.includes(a);
            return (
              <button key={a} className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => setP({ ...p, appliances: on ? p.appliances.filter((x) => x !== a) : [...p.appliances, a] })}>
                {a}
              </button>
            );
          })}
        </div>
      </section>

      <section className="card">
        <h2>Food you like and don't</h2>
        <label className="field">
          <span>Foods and cuisines you like</span>
          <textarea className="snap-text" rows={2} value={p.likes} onChange={(e) => setP({ ...p, likes: e.target.value })} placeholder="Chicken, rice bowls, pasta, Mexican, eggs, smoothies" aria-label="Foods you like" />
        </label>
        <label className="field">
          <span>Foods you dislike</span>
          <textarea className="snap-text" rows={2} value={p.dislikes} onChange={(e) => setP({ ...p, dislikes: e.target.value })} placeholder="Mushrooms, olives, fish" aria-label="Foods you dislike" />
        </label>
        <label className="field">
          <span>Allergies or never eat</span>
          <textarea className="snap-text" rows={1} value={p.avoid} onChange={(e) => setP({ ...p, avoid: e.target.value })} placeholder="Peanuts, pork" aria-label="Allergies or foods you never eat" />
        </label>
        <div className="label">Budget</div>
        <Chips cols={3} label="Budget" value={p.budget} onChange={(budget) => setP({ ...p, budget })} options={[{ value: 'low', label: 'Tight' }, { value: 'normal', label: 'Normal' }, { value: 'any', label: 'Any' }]} />
        <label className="check">
          <input type="checkbox" checked={p.leftovers} onChange={(e) => setP({ ...p, leftovers: e.target.checked })} /> Cook once, eat twice (leftovers for lunch)
        </label>
      </section>

      <section className="card">
        <h2>Your meals</h2>
        <div className="label">Meals a day</div>
        <Chips<number> cols={5} label="Meals a day" value={p.slots.length} onChange={(n) => setP({ ...p, slots: defaultSlots(n) })} options={[2, 3, 4, 5, 6].map((n) => ({ value: n, label: String(n) }))} />
        {p.slots.map((s, i) => (
          <div key={s.id} className="slot-edit">
            <div className="slot-row">
              <input className="slot-name" value={s.name} onChange={(e) => setSlot(i, { name: e.target.value })} aria-label={`Meal ${i + 1} name`} />
              <input className="slot-time" type="time" value={s.time} onChange={(e) => e.target.value && setSlot(i, { time: e.target.value })} aria-label={`${s.name} time`} />
            </div>
            <span className="muted small">Size</span>
            <Chips<MealSize> cols={3} label={`${s.name} size`} value={s.size} onChange={(size) => setSlot(i, { size })} options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }]} />
            <span className="muted small">Cooking time</span>
            <Chips<number>
              cols={5}
              label={`${s.name} cooking time`}
              value={s.cookMin}
              onChange={(cookMin) => setSlot(i, { cookMin })}
              options={[0, 10, 20, 30, 45].map((m) => ({ value: m, label: m === 0 ? 'None' : `${m}m` }))}
            />
          </div>
        ))}
        <p className="muted small">Sizes share out your daily calories. Cooking time is the most you want to spend on that meal.</p>
      </section>

      <button className="btn primary block" disabled={p.slots.some((s) => !s.name.trim())} onClick={() => onSave(p)}>
        Save preferences
      </button>
    </>
  );
}

function MealCard({ date, m, prefs, onSwap }: { date: string; m: PlannedMeal; prefs: MealPrefs; onSwap: () => void }) {
  const slot = prefs.slots.find((x) => x.id === m.slotId);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const loadRecipe = async () => {
    setOpen(true);
    if (m.recipe?.length) return;
    const sample = await getSample();
    if (!sample) return;
    setBusy(true);
    try {
      const r = (await sample.json(recipePrompt(m, prefs.appliances), { cache: { gcTime: 86_400_000 } })) as { steps?: unknown };
      const steps = (Array.isArray(r?.steps) ? r.steps : []).map((x) => String(x).slice(0, 300)).filter(Boolean).slice(0, 10);
      if (steps.length) updatePlannedMeal(date, m.slotId, (x) => ({ ...x, recipe: steps }));
      else toast('No recipe came back. Try again.');
    } catch (e) {
      const t = errorText(e);
      if (t) toast(t);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={'card plan-meal' + (m.logged ? ' done' : '')}>
      <div className="card-head">
        <span className="pill">{slot ? `${slot.time} · ${slot.name}` : 'Meal'}</span>
        <span className="muted small">{m.prepMin ? `${m.prepMin} min` : 'No cooking'}</span>
      </div>
      <h2>{m.name}</h2>
      {m.fixed && <span className="pill accent fit">Your meal · plan built around it</span>}
      {m.why && <p className="muted small">{m.why}</p>}
      <p className="small macro-line">
        <strong>{m.kcal} kcal</strong> · P {m.protein} · C {m.carbs} · F {m.fat}
        {m.appliances.length > 0 && <span className="muted"> · {m.appliances.join(', ')}</span>}
      </p>
      {open && (
        <div className="plan-detail">
          <div className="label">Ingredients</div>
          <ul className="ing-list">
            {m.ingredients.map((i, k) => (
              <li key={k}>
                <span>{i.item}</span>
                <span className="muted">{i.amount}</span>
              </li>
            ))}
          </ul>
          <div className="label">How to make it</div>
          {busy && <p className="muted small">Writing the recipe…</p>}
          {m.recipe && (
            <ol className="steps">
              {m.recipe.map((st, k) => (
                <li key={k}>{st}</li>
              ))}
            </ol>
          )}
        </div>
      )}
      <div className="btn-row wrap">
        <button
          className="btn small primary"
          disabled={m.logged}
          onClick={() => {
            const undo = logPlannedMeal(date, m);
            toast(`Logged ${m.name}`, { label: 'Undo', run: undo });
          }}
        >
          {m.logged ? 'Logged' : 'I ate this'}
        </button>
        {!m.fixed && (
        <button className="btn small" onClick={() => (open ? setOpen(false) : loadRecipe())}>
          {open ? 'Hide recipe' : 'Recipe'}
        </button>
        )}
        {!m.logged && !m.fixed && (
          <button className="btn small ghost" onClick={onSwap}>
            Swap
          </button>
        )}
      </div>
    </section>
  );
}

export function MealPlanPage() {
  const s = useStore();
  const nav = useNav();
  const claude = useClaudeSample();
  const plan = s.mealPlan ?? { prefs: null, days: {}, shopping: [] };
  const [editing, setEditing] = useState(!plan.prefs);
  const [tab, setTab] = useState<'plan' | 'shop'>('plan');
  const today = ymd();
  const planned = Object.keys(plan.days).filter((d) => d >= today).sort();
  const [day, setDay] = useState(planned[0] ?? today);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [swap, setSwap] = useState<{ slotId: string; wish: string } | null>(null);
  const [fixing, setFixing] = useState(false);
  const ctl = useRef<AbortController | null>(null);
  const units = s.profile!.units;

  const generate = async (n: number, from: string = today) => {
    const sample = await getSample();
    if (!sample || !plan.prefs) return;
    const st = getState();
    const days: PlanDayInput[] = Array.from({ length: n }, (_, i) => {
      const date = addDays(from, i);
      const training = isTrainingDay(st, date);
      return { date, label: niceDate(date), targets: targetsFor(st, date), training, fixed: st.mealPlan?.fixed?.[date] ?? [] };
    });
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setBusy(n === 1 ? 'Planning today…' : `Planning ${n} days…`);
    setError(null);
    try {
      const raw = await sample.json(planPrompt(plan.prefs, days, aboutAthlete(st), units), { signal: c.signal, cache: false });
      const r = cleanPlan(raw, plan.prefs, days.map((d) => d.date), Object.fromEntries(days.map((d) => [d.date, d.fixed ?? []])));
      if (!Object.keys(r.days).length) throw { code: 'invalid_json' };
      savePlannedDays(r.days, r.shopping.length ? r.shopping : undefined);
      setDay(days[0].date);
      toast(`Planned ${Object.keys(r.days).length} day${Object.keys(r.days).length === 1 ? '' : 's'}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      if (ctl.current === c) setBusy(null);
    }
  };

  const doSwap = async () => {
    const sample = await getSample();
    if (!sample || !plan.prefs || !swap) return;
    const meals = plan.days[day] ?? [];
    const cur = meals.find((m) => m.slotId === swap.slotId);
    if (!cur) return;
    setBusy('Finding another meal…');
    setError(null);
    try {
      const raw = await sample.json(
        swapPrompt(plan.prefs, day, swap.slotId, targetsFor(getState(), day), cur.name, meals.map((m) => m.name), swap.wish, aboutAthlete(getState()), units),
        { cache: false },
      );
      const m = cleanMeal(raw, swap.slotId);
      if (!m) throw { code: 'invalid_json' };
      updatePlannedMeal(day, swap.slotId, () => m);
      setSwap(null);
      toast(`Swapped in ${m.name}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  if (!claude.text) {
    return (
      <Page title="Meal plan" onBack={nav.back}>
        <Empty>Meal plans are written by Claude, so they work in the Sunup Claude app. Open Sunup from your Claude account to plan meals.</Empty>
      </Page>
    );
  }

  if (editing || !plan.prefs) {
    return (
      <Page title="Meal plan setup" onBack={plan.prefs ? () => setEditing(false) : nav.back}>
        <PrefsForm
          initial={plan.prefs ?? defaultPrefs()}
          onSave={(p) => {
            setMealPrefs(p);
            setEditing(false);
            toast('Preferences saved');
          }}
        />
      </Page>
    );
  }

  const meals = plan.days[day] ?? [];
  const totals = dayTotals(meals);
  const target = targetsFor(s, day);
  const per = slotTargets(target, plan.prefs.slots);
  const aisles = [...new Set(plan.shopping.map((x) => x.aisle))];

  return (
    <Page
      title="Meal plan"
      onBack={nav.back}
      right={
        <button className="btn small ghost" onClick={() => setEditing(true)}>
          Edit
        </button>
      }
    >
      <div className="chips">
        <button className={'chip' + (tab === 'plan' ? ' on' : '')} aria-pressed={tab === 'plan'} onClick={() => setTab('plan')}>
          Meals
        </button>
        <button className={'chip' + (tab === 'shop' ? ' on' : '')} aria-pressed={tab === 'shop'} onClick={() => setTab('shop')}>
          Shopping list{plan.shopping.length ? ` (${plan.shopping.filter((x) => !x.done).length})` : ''}
        </button>
      </div>

      {tab === 'plan' && (
        <>
          <section className="card">
            <div className="btn-row wrap">
              <button className="btn small primary" disabled={!!busy} onClick={() => generate(1)}>
                Plan today
              </button>
              <button className="btn small" disabled={!!busy} onClick={() => generate(3)}>
                Next 3 days
              </button>
              <button className="btn small" disabled={!!busy} onClick={() => generate(7)}>
                Whole week
              </button>
            </div>
            {busy && (
              <div className="busy-row">
                <span className="muted small">{busy} This can take up to a minute.</span>
                <button className="btn small ghost" onClick={() => ctl.current?.abort()}>
                  Stop
                </button>
              </div>
            )}
            {!busy && <p className="muted small">Claude plans meals that hit your targets, using your kitchen, likes and meal times. It uses your Claude plan.</p>}
            {error && <p className="hint">{error}</p>}
          </section>

          <FixedMeals day={day} onAdd={() => setFixing(true)} onReplan={(d) => generate(1, d)} busy={!!busy} />

          {planned.length > 0 && (
            <div className="chips scroll" role="tablist" aria-label="Planned days">
              {planned.map((d) => (
                <button key={d} role="tab" aria-selected={d === day} className={'chip' + (d === day ? ' on' : '')} onClick={() => setDay(d)}>
                  {niceDate(d)}
                </button>
              ))}
            </div>
          )}

          {meals.length === 0 ? (
            <Empty>No meals planned for {niceDate(day).toLowerCase()} yet. Tap Plan today to get started.</Empty>
          ) : (
            <>
              <section className="card">
                <div className="card-head">
                  <h2>{niceDate(day)}</h2>
                  <span className="muted small">{isTrainingDay(s, day) ? 'Training day' : 'Rest day'}</span>
                </div>
                <p className="small">
                  Plan <strong>{totals.kcal}</strong> of {target.kcal} kcal · protein {totals.protein} of {target.protein} g · carbs {totals.carbs} of {target.carbs} g
                </p>
              </section>
              {meals.map((m) => (
                <MealCard key={m.slotId + m.name} date={day} m={m} prefs={plan.prefs!} onSwap={() => setSwap({ slotId: m.slotId, wish: '' })} />
              ))}
            </>
          )}
        </>
      )}

      {tab === 'shop' && (
        <>
          {plan.shopping.length === 0 && <Empty>Plan a few days and the shopping list for them appears here.</Empty>}
          {aisles.map((a) => (
            <section key={a} className="card">
              <h2>{a}</h2>
              {plan.shopping.map((x, i) =>
                x.aisle !== a ? null : (
                  <label key={i} className={'check shop' + (x.done ? ' done' : '')}>
                    <input type="checkbox" checked={x.done} onChange={() => toggleShopping(i)} />
                    <span>{x.item}</span>
                    <span className="muted small">{x.amount}</span>
                  </label>
                ),
              )}
            </section>
          ))}
        </>
      )}

      {fixing && <FixedMealSheet startDay={day} onClose={() => setFixing(false)} />}
      {swap && (
        <Sheet title="Swap this meal" onClose={() => setSwap(null)}>
          <p className="muted small">
            Claude suggests a different meal with about the same calories ({per[swap.slotId]?.kcal ?? '?'} kcal) and protein.
          </p>
          <label className="field">
            <span>Anything you'd like instead? (optional)</span>
            <input className="search" value={swap.wish} onChange={(e) => setSwap({ ...swap, wish: e.target.value })} placeholder="Something with pasta, no cooking" aria-label="What you'd like instead" />
          </label>
          {error && <p className="hint">{error}</p>}
          <button className="btn primary block" disabled={!!busy} onClick={doSwap}>
            {busy ?? 'Swap meal'}
          </button>
        </Sheet>
      )}
    </Page>
  );
}

/** Meals the person already knows they'll have, shown above the plan for the chosen day. */
function FixedMeals({ day, onAdd, onReplan, busy }: { day: string; onAdd: () => void; onReplan: (d: string) => void; busy: boolean }) {
  const s = useStore();
  const prefs = s.mealPlan!.prefs!;
  const list = s.mealPlan?.fixed?.[day] ?? [];
  const planned = s.mealPlan?.days[day] ?? [];
  const stale = list.some((f) => !planned.some((m) => m.slotId === f.slotId && m.fixed && m.name === f.text.slice(0, 90)));
  return (
    <section className="card">
      <div className="card-head">
        <h2>Meals you already know</h2>
        <button className="btn small" onClick={onAdd}>
          + Add
        </button>
      </div>
      {list.length === 0 ? (
        <p className="muted small">School lunch, a team dinner, a shake after practice? Add it and Claude plans the rest of the day around it so you still hit your targets.</p>
      ) : (
        <>
          {list.map((f) => {
            const slot = prefs.slots.find((x) => x.id === f.slotId);
            return (
              <div key={f.slotId} className="food-row inline">
                <span>
                  <strong>{slot?.name ?? 'Meal'}:</strong> {f.text}
                  {f.kcal ? <span className="muted small"> · {f.kcal} kcal</span> : null}
                </span>
                <button className="link-btn" onClick={() => removeFixedMeal(day, f.slotId)} aria-label={`Remove ${f.text}`}>
                  Remove
                </button>
              </div>
            );
          })}
          {stale && planned.length > 0 && (
            <button className="btn small primary" disabled={busy} onClick={() => onReplan(day)}>
              Re-plan {niceDate(day).toLowerCase()} around these
            </button>
          )}
        </>
      )}
    </section>
  );
}

function FixedMealSheet({ startDay, onClose }: { startDay: string; onClose: () => void }) {
  const s = useStore();
  const prefs = s.mealPlan!.prefs!;
  const today = ymd();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const [picked, setPicked] = useState<string[]>([startDay >= today ? startDay : today]);
  const [slotId, setSlotId] = useState(prefs.slots[Math.min(1, prefs.slots.length - 1)].id);
  const [text, setText] = useState('');
  const [kcal, setKcal] = useState<number | null>(null);
  const [protein, setProtein] = useState<number | null>(null);
  const [carbs, setCarbs] = useState<number | null>(null);
  const [fat, setFat] = useState<number | null>(null);
  return (
    <Sheet title="A meal you already know" onClose={onClose}>
      <label className="field">
        <span>What is it?</span>
        <input className="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="School lunch: 2 slices pizza, apple, chocolate milk" aria-label="What the meal is" />
      </label>
      <div className="label">Which meal</div>
      <Chips cols={Math.min(3, prefs.slots.length)} label="Which meal" value={slotId} onChange={setSlotId} options={prefs.slots.map((x) => ({ value: x.id, label: `${x.name} ${x.time}` }))} />
      <div className="label">Which days</div>
      <div className="chips wrap">
        {days.map((d) => {
          const on = picked.includes(d);
          return (
            <button key={d} className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== d) : [...picked, d])}>
              {niceDate(d)}
            </button>
          );
        })}
      </div>
      <div className="label">Numbers, if you know them (optional)</div>
      <div className="snap-nums">
        <NumField label="Calories" value={kcal} onChange={setKcal} suffix="kcal" decimal={false} />
        <NumField label="Protein" value={protein} onChange={setProtein} suffix="P" />
        <NumField label="Carbs" value={carbs} onChange={setCarbs} suffix="C" />
        <NumField label="Fat" value={fat} onChange={setFat} suffix="F" />
      </div>
      <p className="muted small">Leave them blank and Claude estimates the meal when it plans the day.</p>
      <button
        className="btn primary block"
        disabled={text.trim().length < 2 || picked.length === 0}
        onClick={() => {
          setFixedMeal(picked, { slotId, text: text.trim(), ...(kcal ? { kcal, protein: protein ?? undefined, carbs: carbs ?? undefined, fat: fat ?? undefined } : {}) });
          toast(`Added to ${picked.length} day${picked.length === 1 ? '' : 's'}. Plan those days to build around it.`);
          onClose();
        }}
      >
        Add meal
      </button>
    </Sheet>
  );
}
