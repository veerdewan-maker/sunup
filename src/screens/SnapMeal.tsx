import { useEffect, useRef, useState } from 'react';
import { Chips, NumField, Sheet, toast } from '../components/ui';
import { cleanEstimate, errorText, estimatePrompt, getSample, type Estimate, type EstimateItem } from '../lib/claude';
import { deleteFoodEntry, getState, quickAdd, saveMealItems, useStore } from '../store';
import type { Meal } from '../types';
import { MEALS } from './Eat';

/** Whether this view can ask Claude, and whether it can send photos. */
export function useClaudeSample(): { text: boolean; photos: boolean; maxPhotos: number } {
  const [caps, setCaps] = useState({ text: false, photos: false, maxPhotos: 1 });
  useEffect(() => {
    let live = true;
    getSample().then(async (s) => {
      if (!s || !live) return;
      const lim = await s.limits().catch(() => null);
      if (live) setCaps({ text: true, photos: !!lim?.images, maxPhotos: Math.min(3, lim?.images?.maxCount ?? 1) });
    });
    return () => {
      live = false;
    };
  }, []);
  return caps;
}

/** Photo + description -> Claude estimates each food -> check the numbers -> log them. */
const PORTIONS: { value: number; label: string }[] = [
  { value: 1, label: 'All' },
  { value: 0.75, label: '¾' },
  { value: 0.5, label: 'Half' },
  { value: 0.25, label: '¼' },
];

export function SnapMeal({ date, meal, initialText = '', photos, maxPhotos = 1, onClose, onDone }: { date: string; meal: Meal; initialText?: string; photos: boolean; maxPhotos?: number; onClose: () => void; onDone: () => void }) {
  const s = useStore();
  const [shots, setShots] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [eaten, setEaten] = useState(1);
  const [saveAs, setSaveAs] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [est, setEst] = useState<Estimate | null>(null);
  const [toMeal, setToMeal] = useState<Meal>(meal);
  const ctl = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => ctl.current?.abort(), []);
  // One preview URL per photo, kept until that photo is removed, so images never point at a revoked URL.
  const urlCache = useRef(new Map<File, string>());
  useEffect(() => {
    const cache = urlCache.current;
    for (const [f, u] of cache) if (!shots.includes(f)) {
      URL.revokeObjectURL(u);
      cache.delete(f);
    }
    for (const f of shots) if (!cache.has(f)) cache.set(f, URL.createObjectURL(f));
    setPreviews(shots.map((f) => cache.get(f)!));
  }, [shots]);
  useEffect(() => () => urlCache.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const photo = shots[0] ?? null;
  const preview = previews[0] ?? null;

  const run = async () => {
    const sample = await getSample();
    if (!sample) return;
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setBusy(true);
    setError(null);
    try {
      const raw = await sample.json(estimatePrompt(text, shots.length, s.profile?.units ?? 'kg'), {
        signal: c.signal,
        ...(shots.length ? { images: shots } : {}),
      });
      const e = cleanEstimate(raw);
      setEst(e);
      if (!e.items.length) setError(e.note || 'No food was found. Add a description or try another photo.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      if (ctl.current === c) setBusy(false);
    }
  };

  const patch = (i: number, p: Partial<EstimateItem>) => setEst((e) => (e ? { ...e, items: e.items.map((it, k) => (k === i ? { ...it, ...p } : it)) } : e));
  const items = est?.items ?? [];
  const scaled = (it: EstimateItem) => ({ kcal: Math.round(it.kcal * eaten), protein: Math.round(it.protein * eaten * 10) / 10, carbs: Math.round(it.carbs * eaten * 10) / 10, fat: Math.round(it.fat * eaten * 10) / 10 });
  const total = items.map(scaled).reduce((a, it) => ({ kcal: a.kcal + it.kcal, protein: a.protein + it.protein, carbs: a.carbs + it.carbs, fat: a.fat + it.fat }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });

  return (
    <Sheet title={photos ? 'Snap a meal' : 'Describe a meal'} onClose={onClose}>
      {!est && (
        <>
          {photos && (
            <>
              <input
                ref={input}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                capture="environment"
                hidden
                aria-label="Meal photo"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setShots((cur) => [...cur, f].slice(0, maxPhotos));
                  e.target.value = '';
                }}
              />
              {shots.length === 0 ? (
                <button className="snap-drop" onClick={() => input.current?.click()}>
                  <strong>Take or choose a photo</strong>
                  <span className="muted small">Shoot from above with the whole plate in frame. A fork or your hand next to it helps judge the portion.</span>
                </button>
              ) : (
                <div className="snap-shots">
                  {previews.map((u, i) => (
                    <div key={u} className="snap-shot">
                      <img src={u} alt={`Meal photo ${i + 1}`} />
                      <button className="snap-x" onClick={() => setShots((cur) => cur.filter((_, k) => k !== i))} aria-label={`Remove photo ${i + 1}`}>
                        ✕
                      </button>
                    </div>
                  ))}
                  {shots.length < maxPhotos && (
                    <button className="snap-add" onClick={() => input.current?.click()}>
                      + Side view or nutrition label
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          <label className="field">
            <span>{photos ? 'Describe it (helps a lot)' : 'What did you eat?'}</span>
            <textarea
              className="snap-text"
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Chicken burrito bowl, extra rice, a little sour cream, cooked in olive oil"
              aria-label="Meal description"
            />
          </label>
          <p className="muted small">Claude estimates each food from your {photos ? 'photo and ' : ''}words using your Claude plan. You can fix any number before adding it.</p>
          {error && <p className="hint">{error}</p>}
          <div className="btn-col">
            <button className="btn primary block" disabled={busy || (!photo && text.trim().length < 3)} onClick={run}>
              {busy ? 'Estimating…' : 'Estimate calories and macros'}
            </button>
            {busy && (
              <button className="btn block ghost" onClick={() => ctl.current?.abort()}>
                Stop
              </button>
            )}
          </div>
        </>
      )}

      {est && (
        <>
          {preview && <img className="snap-thumb" src={preview} alt="Your meal" />}
          {est.note && <p className="muted small">{est.note}</p>}
          <span className={'pill snap-pill' + (est.confidence === 'high' ? ' accent' : '')}>
            {est.confidence === 'high' ? 'Confident estimate' : est.confidence === 'low' ? 'Rough estimate: check portions' : 'Fair estimate'}
          </span>
          {error && <p className="hint">{error}</p>}
          {items.map((it, i) => (
            <div key={i} className="snap-item">
              <div className="snap-item-head">
                <strong>{it.name}</strong>
                <button className="link-btn" onClick={() => setEst({ ...est, items: items.filter((_, k) => k !== i) })} aria-label={`Remove ${it.name}`}>
                  Remove
                </button>
              </div>
              {it.portion && <span className="muted small">{it.portion}</span>}
              <div className="snap-nums">
                <NumField label={`${it.name} calories`} value={it.kcal} onChange={(v) => patch(i, { kcal: Math.round(v ?? 0) })} suffix="kcal" decimal={false} />
                <NumField label={`${it.name} protein`} value={it.protein} onChange={(v) => patch(i, { protein: v ?? 0 })} suffix="P" />
                <NumField label={`${it.name} carbs`} value={it.carbs} onChange={(v) => patch(i, { carbs: v ?? 0 })} suffix="C" />
                <NumField label={`${it.name} fat`} value={it.fat} onChange={(v) => patch(i, { fat: v ?? 0 })} suffix="F" />
              </div>
            </div>
          ))}
          {items.length > 0 && (
            <>
              <div className="label">How much did you eat?</div>
              <Chips<number> cols={4} label="How much did you eat" value={eaten} onChange={setEaten} options={PORTIONS} />
              <div className="stats">
                <div>
                  <strong>{Math.round(total.kcal)}</strong>
                  <span>kcal</span>
                </div>
                <div>
                  <strong style={{ color: 'var(--protein)' }}>{Math.round(total.protein)}</strong>
                  <span>protein</span>
                </div>
                <div>
                  <strong style={{ color: 'var(--carbs)' }}>{Math.round(total.carbs)}</strong>
                  <span>carbs</span>
                </div>
                <div>
                  <strong style={{ color: 'var(--fat)' }}>{Math.round(total.fat)}</strong>
                  <span>fat</span>
                </div>
              </div>
              <div className="label">Meal</div>
              <Chips cols={2} label="Meal" value={toMeal} onChange={setToMeal} options={MEALS.map((x) => ({ value: x.id, label: x.label }))} />
              <label className="check">
                <input type="checkbox" checked={saveAs} onChange={(e) => setSaveAs(e.target.checked)} /> Save as a meal I eat often
              </label>
              {saveAs && (
                <input className="search" value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder={items[0]?.name ?? 'My meal'} aria-label="Saved meal name" />
              )}
            </>
          )}
          <div className="btn-col">
            {items.length > 0 && (
              <button
                className="btn primary block"
                onClick={() => {
                  const before = getState().foodEntries.length;
                  const part = eaten === 1 ? '' : ` (ate ${PORTIONS.find((p) => p.value === eaten)!.label.toLowerCase()})`;
                  const rows = items.map((it) => ({ name: it.name, qtyLabel: (it.portion ? `${it.portion} · estimate` : 'Estimate') + part, ...scaled(it) }));
                  for (const r of rows) quickAdd(date, toMeal, r.name, { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat }, r.qtyLabel);
                  if (saveAs) saveMealItems(saveName || items[0]?.name || 'My meal', rows);
                  const added = getState().foodEntries.slice(before).map((e) => e.id);
                  toast(`Added ${added.length} item${added.length === 1 ? '' : 's'}${saveAs ? ' and saved the meal' : ''}`, { label: 'Undo', run: () => added.forEach((id) => deleteFoodEntry(id)) });
                  onDone();
                }}
              >
                Add to {MEALS.find((m) => m.id === toMeal)!.label.toLowerCase()}
              </button>
            )}
            <button className="btn block ghost" onClick={() => setEst(null)}>
              Change photo or description
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}
