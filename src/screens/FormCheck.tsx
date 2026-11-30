import { useEffect, useRef, useState } from 'react';
import { Sheet, toast } from '../components/ui';
import { getSport } from '../data/sports';
import { errorText, getSample } from '../lib/claude';
import { cleanForm, formCheckPrompt, lastCheck, videoFrames, type FormResult } from '../lib/formcheck';
import { niceDate } from '../lib/util';
import { getState, saveFormCheck, useStore } from '../store';
import type { Exercise } from '../types';
import { useClaudeSample } from './SnapMeal';

function about(): string {
  const p = getState().profile;
  if (!p) return 'an athlete';
  const sport = getSport(p.sport);
  return `${p.age} years old, ${p.experience === 'new' ? 'new to lifting' : 'has lifting experience'}${sport ? `, ${sport.label.toLowerCase()} athlete` : ''}`;
}

/** Film a set (or snap a photo), and Claude coaches the form against the exercise's cues. */
export function FormCheckButton({ ex }: { ex: Exercise }) {
  const s = useStore();
  const caps = useClaudeSample();
  const [open, setOpen] = useState(false);
  if (!caps.photos) return null;
  const last = lastCheck(s.formChecks, ex.id);
  return (
    <div className="form-check-cta">
      <button className="btn small" onClick={() => setOpen(true)}>
        Check my form
      </button>
      {last && (
        <span className="muted small">
          Last check {niceDate(last.date).toLowerCase()}: {last.fixes[0] ? `work on "${last.fixes[0].cue}"` : 'looked good'}
        </span>
      )}
      {open && <FormCheckSheet ex={ex} maxFrames={caps.maxPhotos} onClose={() => setOpen(false)} />}
    </div>
  );
}

function FormCheckSheet({ ex, maxFrames, onClose }: { ex: Exercise; maxFrames: number; onClose: () => void }) {
  const [frames, setFrames] = useState<Blob[]>([]);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FormResult | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ctl = useRef<AbortController | null>(null);

  useEffect(() => {
    const urls = frames.map((f) => URL.createObjectURL(f));
    setThumbs(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [frames]);
  useEffect(() => () => ctl.current?.abort(), []);

  const pick = async (file: File) => {
    setError(null);
    setResult(null);
    if (file.type.startsWith('video/')) {
      setBusy('Pulling frames from your video…');
      try {
        const f = await videoFrames(file, Math.max(1, Math.min(4, maxFrames)));
        if (!f.length) throw new Error('none');
        setFrames(f);
      } catch {
        setError('That video could not be read here. Try a shorter clip, or take 2 or 3 photos at the bottom and top of the rep.');
      } finally {
        setBusy(null);
      }
    } else {
      setFrames((cur) => [...cur, file].slice(0, Math.max(1, maxFrames)));
    }
  };

  const run = async () => {
    const sample = await getSample();
    if (!sample || !frames.length) return;
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setBusy('Coach is watching your rep…');
    setError(null);
    try {
      const raw = await sample.json(formCheckPrompt(ex, frames.length, note, about()), { images: frames, signal: c.signal, cache: false });
      const r = cleanForm(raw);
      setResult(r);
      if (r.good.length || r.fixes.length) saveFormCheck({ exId: ex.id, summary: r.summary, good: r.good, fixes: r.fixes.map(({ issue, cue }) => ({ issue, cue })) });
    } catch (e) {
      setError(errorText(e));
    } finally {
      if (ctl.current === c) setBusy(null);
    }
  };

  return (
    <Sheet title={`Form check: ${ex.name}`} onClose={onClose}>
      {!result && (
        <>
          <p className="muted small">Film one set from the side, about 3 metres away, with your whole body in frame. Claude looks at a few frames and compares them with how the exercise should look.</p>
          <input
            ref={input}
            type="file"
            accept="video/*,image/jpeg,image/png,image/webp"
            hidden
            aria-label="Form video or photo"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) pick(f);
            }}
          />
          {frames.length === 0 ? (
            <button className="snap-drop" onClick={() => input.current?.click()} disabled={!!busy}>
              <strong>Choose a video or photo</strong>
              <span className="muted small">A 5 to 20 second clip works best.</span>
            </button>
          ) : (
            <div className="snap-shots">
              {thumbs.map((u, i) => (
                <div key={u} className="snap-shot">
                  <img src={u} alt={`Frame ${i + 1}`} />
                </div>
              ))}
              <button className="snap-add" onClick={() => setFrames([])}>
                Start again
              </button>
            </div>
          )}
          <label className="field">
            <span>Anything you want checked? (optional)</span>
            <input className="search" value={note} onChange={(e) => setNote(e.target.value)} placeholder="My lower back feels it" aria-label="What to check" />
          </label>
          {busy && <p className="muted small">{busy}</p>}
          {error && <p className="hint">{error}</p>}
          <div className="btn-col">
            <button className="btn primary block" disabled={!frames.length || !!busy} onClick={run}>
              Check my form
            </button>
            {busy && (
              <button className="btn block ghost" onClick={() => ctl.current?.abort()}>
                Stop
              </button>
            )}
          </div>
        </>
      )}
      {result && (
        <div className="form-result">
          {thumbs.length > 0 && (
            <div className="frame-strip">
              {thumbs.map((u, i) => (
                <img key={u} src={u} alt={`Frame ${i + 1}`} />
              ))}
            </div>
          )}
          <p>{result.summary}</p>
          {result.safety && <p className="hint">{result.safety}</p>}
          {result.good.length > 0 && (
            <>
              <div className="label">Doing well</div>
              <ul className="focus-list">
                {result.good.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            </>
          )}
          {result.fixes.map((f, i) => (
            <div key={i} className="fix">
              <div className="label">Fix {i + 1}</div>
              <strong>{f.issue}</strong>
              <span className="cue">Think: "{f.cue}"</span>
              {f.why && <span className="muted small">{f.why}</span>}
            </div>
          ))}
          {result.angle && <p className="muted small">Next time: {result.angle}</p>}
          <p className="muted small">This is coaching from a few still frames, not a medical opinion. Stop if something hurts.</p>
          <div className="btn-col">
            <button
              className="btn primary block"
              onClick={() => {
                toast(result.fixes.length ? `Saved. Next set, think "${result.fixes[0].cue}".` : 'Saved');
                onClose();
              }}
            >
              Got it
            </button>
            <button className="btn block ghost" onClick={() => setResult(null)}>
              Check another clip
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
