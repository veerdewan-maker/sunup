import { useEffect, useRef, useState } from 'react';
import { Chips, NumField, Sheet, toast } from '../components/ui';
import { cleanEstimate, errorText, estimatePrompt, getSample, type Estimate, type EstimateItem } from '../lib/claude';
import { deleteFoodEntry, getState, quickAdd, useStore } from '../store';
import type { Meal } from '../types';
import { MEALS } from './Eat';

/** Whether this view can ask Claude, and whether it can send photos. */
export function useClaudeSample(): { text: boolean; photos: boolean } {
  const [caps, setCaps] = useState({ text: false, photos: false });
  useEffect(() => {
    let live = true;
    getSample().then(async (s) => {
      if (!s || !live) return;
      const lim = await s.limits().catch(() => null);
      if (live) setCaps({ text: true, photos: !!lim?.images });
    });
    return () => {
      live = false;
    };
  }, []);
  return caps;
}

/** Photo + description -> Claude estimates each food -> check the numbers -> log them. */
export function SnapMeal({ date, meal, initialText = '', photos, onClose, onDone }: { date: string; meal: Meal; initialText?: string; photos: boolean; onClose: () => void; onDone: () => void }) {
  const s = useStore();
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [est, setEst] = useState<Estimate | null>(null);
  const [toMeal, setToMeal] = useState<Meal>(meal);
  const ctl = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => ctl.current?.abort(), []);
  useEffect(() => {
    if (!photo) return setPreview(null);
    const u = URL.createObjectURL(photo);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);

  const run = async () => {
    const sample = await getSample();
    if (!sample) return;
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setBusy(true);
    setError(null);
    try {
      const raw = await sample.json(estimatePrompt(text, !!photo, s.profile?.units ?? 'kg'), {
        signal: c.signal,
        ...(photo ? { images: [photo] } : {}),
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
  const total = items.reduce((a, it) => ({ kcal: a.kcal + it.kcal, protein: a.protein + it.protein, carbs: a.carbs + it.carbs, fat: a.fat + it.fat }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });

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
                  setPhoto(e.target.files?.[0] ?? null);
                  e.target.value = '';
                }}
              />
              {preview ? (
                <button className="snap-photo" onClick={() => input.current?.click()} aria-label="Change photo">
                  <img src={preview} alt="Your meal" />
                </button>
              ) : (
                <button className="snap-drop" onClick={() => input.current?.click()}>
                  <strong>Take or choose a photo</strong>
                  <span className="muted small">Shoot from above with the whole plate in frame.</span>
                </button>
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
            </>
          )}
          <div className="btn-col">
            {items.length > 0 && (
              <button
                className="btn primary block"
                onClick={() => {
                  const before = getState().foodEntries.length;
                  for (const it of items) quickAdd(date, toMeal, it.name, { kcal: it.kcal, protein: it.protein, carbs: it.carbs, fat: it.fat }, it.portion ? `${it.portion} · estimate` : 'Estimate');
                  const added = getState().foodEntries.slice(before).map((e) => e.id);
                  toast(`Added ${added.length} item${added.length === 1 ? '' : 's'}`, { label: 'Undo', run: () => added.forEach((id) => deleteFoodEntry(id)) });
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
