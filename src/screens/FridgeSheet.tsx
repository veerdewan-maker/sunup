import { useEffect, useRef, useState } from 'react';
import { Sheet, toast } from '../components/ui';
import { getSport } from '../data/sports';
import { errorText, getSample } from '../lib/claude';
import { cleanFridge, recipePrompt, slotForNow } from '../lib/mealplan';
import { totalsFor } from '../lib/stats';
import { GOAL_LABEL } from '../lib/targets';
import { ymd } from '../lib/util';
import { deleteFoodEntry, getState, quickAdd, savePlannedDays, targetsFor, useStore } from '../store';
import type { PlannedMeal } from '../types';
import { fridgePrompt } from '../lib/mealplan';

type Idea = PlannedMeal & { missing: string[] };

/** Snap the fridge (or list what's there) and get 3 meals that fit what's left of today's targets. */
export function FridgeSheet({ photos, maxPhotos, onClose }: { photos: boolean; maxPhotos: number; onClose: () => void }) {
  const s = useStore();
  const today = ymd();
  const [shots, setShots] = useState<File[]>([]);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [res, setRes] = useState<{ seen: string; meals: Idea[] } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ctl = useRef<AbortController | null>(null);
  const prefs = s.mealPlan?.prefs ?? null;
  const slot = slotForNow(prefs);
  const t = targetsFor(s, today);
  const eaten = totalsFor(s.foodEntries, today);
  const remaining = { kcal: Math.round(t.kcal - eaten.kcal), protein: Math.round(t.protein - eaten.protein), carbs: Math.round(t.carbs - eaten.carbs), fat: Math.round(t.fat - eaten.fat) };

  useEffect(() => {
    const urls = shots.map((f) => URL.createObjectURL(f));
    setThumbs(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [shots]);
  useEffect(() => () => ctl.current?.abort(), []);

  const run = async () => {
    const sample = await getSample();
    if (!sample) return;
    const st = getState();
    const p = st.profile!;
    const sport = getSport(p.sport);
    const loggedSlots = new Set((st.mealPlan?.days[today] ?? []).filter((m) => m.logged).map((m) => m.slotId));
    const now = new Date().getHours() * 60 + new Date().getMinutes();
    const mealsLeft = prefs ? prefs.slots.filter((x) => !loggedSlots.has(x.id) && Number(x.time.slice(0, 2)) * 60 + Number(x.time.slice(3)) >= now - 90).length : 2;
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setBusy('Looking in your fridge…');
    setError(null);
    try {
      const raw = await sample.json(
        fridgePrompt({ prefs, slot, remaining, mealsLeft, ingredients: text, photos: shots.length, about: `${p.age} years old${sport ? `, ${sport.label.toLowerCase()} athlete` : ''}, goal: ${GOAL_LABEL[p.goal].toLowerCase()}`, units: p.units }),
        { signal: c.signal, cache: false, ...(shots.length ? { images: shots } : {}) },
      );
      const r = cleanFridge(raw, slot?.id ?? 'now');
      if (!r.meals.length) throw { code: 'empty_completion' };
      setRes(r);
    } catch (e) {
      setError(errorText(e));
    } finally {
      if (ctl.current === c) setBusy(null);
    }
  };

  const recipe = async (i: number) => {
    setOpen(open === i ? null : i);
    const m = res!.meals[i];
    if (m.recipe?.length || open === i) return;
    const sample = await getSample();
    if (!sample) return;
    try {
      const r = (await sample.json(recipePrompt(m, prefs?.appliances ?? ['Stovetop', 'Oven', 'Microwave']), { cache: { gcTime: 86_400_000 } })) as { steps?: unknown };
      const steps = (Array.isArray(r?.steps) ? r.steps : []).map((x) => String(x).slice(0, 300)).slice(0, 10);
      setRes((cur) => (cur ? { ...cur, meals: cur.meals.map((x, k) => (k === i ? { ...x, recipe: steps } : x)) } : cur));
    } catch (e) {
      const msg = errorText(e);
      if (msg) toast(msg);
    }
  };

  return (
    <Sheet title="Cook with what I have" onClose={onClose}>
      {!res && (
        <>
          <p className="muted small">
            Left today: <strong>{Math.max(0, remaining.kcal)} kcal</strong> and <strong>{Math.max(0, remaining.protein)} g protein</strong>. Claude suggests 3 meals from what you have{slot ? ` for ${slot.name.toLowerCase()}` : ''}.
          </p>
          {photos && (
            <>
              <input
                ref={input}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                hidden
                aria-label="Fridge photo"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) setShots((cur) => [...cur, f].slice(0, maxPhotos));
                }}
              />
              {shots.length === 0 ? (
                <button className="snap-drop" onClick={() => input.current?.click()}>
                  <strong>Snap your fridge or pantry</strong>
                  <span className="muted small">Open the door wide. Add a second photo for the cupboard.</span>
                </button>
              ) : (
                <div className="snap-shots">
                  {thumbs.map((u, i) => (
                    <div key={u} className="snap-shot">
                      <img src={u} alt={`Kitchen photo ${i + 1}`} />
                    </div>
                  ))}
                  {shots.length < maxPhotos && (
                    <button className="snap-add" onClick={() => input.current?.click()}>
                      + Another shelf
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          <label className="field">
            <span>{photos ? 'Anything not in the photo?' : 'What do you have?'}</span>
            <textarea className="snap-text" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Leftover rice, frozen peas, tortillas" aria-label="Ingredients you have" />
          </label>
          {busy && <p className="muted small">{busy}</p>}
          {error && <p className="hint">{error}</p>}
          <div className="btn-col">
            <button className="btn primary block" disabled={!!busy || (!shots.length && text.trim().length < 3)} onClick={run}>
              Find meals
            </button>
            {busy && (
              <button className="btn block ghost" onClick={() => ctl.current?.abort()}>
                Stop
              </button>
            )}
          </div>
        </>
      )}
      {res && (
        <>
          {res.seen && <p className="muted small">Claude spotted: {res.seen}</p>}
          {res.meals.map((m, i) => (
            <section key={i} className="card idea">
              <div className="card-head">
                <h2>{m.name}</h2>
                <span className="muted small">{m.prepMin ? `${m.prepMin} min` : 'No cooking'}</span>
              </div>
              {m.why && <p className="muted small">{m.why}</p>}
              <p className="small">
                <strong>{m.kcal} kcal</strong> · P {m.protein} · C {m.carbs} · F {m.fat}
              </p>
              {m.missing.length > 0 && <p className="small">You'd also need: {m.missing.join(', ')}</p>}
              {open === i && (
                <div className="plan-detail">
                  <ul className="ing-list">
                    {m.ingredients.map((x, k) => (
                      <li key={k}>
                        <span>{x.item}</span>
                        <span className="muted">{x.amount}</span>
                      </li>
                    ))}
                  </ul>
                  {m.recipe ? (
                    <ol className="steps">
                      {m.recipe.map((st, k) => (
                        <li key={k}>{st}</li>
                      ))}
                    </ol>
                  ) : (
                    <p className="muted small">Writing the recipe…</p>
                  )}
                </div>
              )}
              <div className="btn-row wrap">
                <button
                  className="btn small primary"
                  onClick={() => {
                    const before = getState().foodEntries.length;
                    quickAdd(today, slot?.logAs ?? 'dinner', m.name, { kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat }, 'Cooked from home');
                    const id = getState().foodEntries[before]?.id;
                    toast(`Logged ${m.name}`, { label: 'Undo', run: () => id && deleteFoodEntry(id) });
                    onClose();
                  }}
                >
                  I made this
                </button>
                <button className="btn small" onClick={() => recipe(i)}>
                  {open === i ? 'Hide recipe' : 'Recipe'}
                </button>
                {slot && (
                  <button
                    className="btn small ghost"
                    onClick={() => {
                      const day = getState().mealPlan?.days[today] ?? [];
                      const { missing: _m, ...meal } = m;
                      savePlannedDays({ [today]: [...day.filter((x) => x.slotId !== slot.id), { ...meal, slotId: slot.id }] });
                      toast(`Set as today's ${slot.name.toLowerCase()}`);
                    }}
                  >
                    Use for {slot.name.toLowerCase()}
                  </button>
                )}
              </div>
            </section>
          ))}
          <button className="btn block ghost" onClick={() => setRes(null)}>
            Try different ingredients
          </button>
        </>
      )}
    </Sheet>
  );
}
