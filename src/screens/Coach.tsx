import { useEffect, useRef, useState } from 'react';
import { Empty, Page, toast } from '../components/ui';
import { errorText, getSample } from '../lib/claude';
import { coachInstructions, coachTools, SUGGESTIONS } from '../lib/coach';
import { ymd } from '../lib/util';
import { useNav } from '../nav';
import { addMeet, getState, logPractice, quickAdd, setCoach, setReadiness, swapPlanExercise, useStore } from '../store';
import type { CoachTurn } from '../types';
import { useClaudeSample } from './SnapMeal';

/** A chat with a coach that knows your training, food and readiness, and can change the app for you. */
export function CoachPage() {
  const s = useStore();
  const nav = useNav();
  const caps = useClaudeSample();
  const [toolsOk, setToolsOk] = useState(false);
  const [draft, setDraft] = useState('');
  const [live, setLive] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ctl = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const turns = s.coach ?? [];

  useEffect(() => {
    getSample().then((x) => x?.limits().then((l) => setToolsOk(!!l.tools)).catch(() => undefined));
    return () => ctl.current?.abort();
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [turns.length, live]);

  const send = async (text: string) => {
    const msg = text.trim();
    const sample = await getSample();
    if (!msg || !sample || busy) return;
    const history: CoachTurn[] = [...turns, { role: 'user', text: msg }];
    setCoach(history);
    setDraft('');
    setBusy(true);
    setLive('');
    const actions: string[] = [];
    const c = new AbortController();
    ctl.current = c;
    const today = ymd();
    const tools = coachTools(
      getState,
      {
        logFood: (meal, name, m) => quickAdd(today, meal, name, m, 'From coach'),
        setLighter: (on) => {
          const r = getState().readiness?.[today];
          setReadiness(today, { sleep: r?.sleep ?? 2, soreness: r?.soreness ?? 2, energy: r?.energy ?? 2, light: on });
        },
        addMeet: (date, name) => addMeet(date, name),
        logPractice: (kind, minutes, effort) => logPractice({ date: today, kind, minutes, effort }),
        swap: (dayId, index, exId) => swapPlanExercise(dayId, index, exId),
      },
      (what) => actions.push(what),
    );
    // Standing instructions and fresh athlete data go first, then the recent conversation.
    const input = [
      { role: 'user' as const, content: coachInstructions(getState()) },
      ...history.slice(-12).map((t) => ({ role: t.role, content: t.text })),
    ];
    try {
      const { text: answer } = (await sample(input, {
        signal: c.signal,
        cache: false,
        onText: ({ text: t }: { text: string }) => setLive(t),
        ...(toolsOk ? { tools } : {}),
      })) as { text: string };
      setCoach([...history, { role: 'assistant', text: answer.trim(), actions }]);
      if (actions.length) toast(actions[actions.length - 1]);
    } catch (e) {
      const partial = (e as { text?: string })?.text;
      const err = errorText(e);
      setCoach([...history, { role: 'assistant', text: [partial, err].filter(Boolean).join('\n\n') || 'Stopped.', actions }]);
    } finally {
      setBusy(false);
      setLive(null);
    }
  };

  if (!caps.text) {
    return (
      <Page title="Coach" onBack={nav.back}>
        <Empty>The coach is Claude, so it works in the Sunup Claude app. Open Sunup from your Claude account to chat with it.</Empty>
      </Page>
    );
  }

  return (
    <Page
      title="Coach"
      onBack={nav.back}
      right={
        turns.length > 0 ? (
          <button className="btn small ghost" onClick={() => setCoach([])} disabled={busy}>
            New chat
          </button>
        ) : undefined
      }
    >
      <div className="chat">
        {turns.length === 0 && (
          <section className="card tip">
            <h2>Ask your coach anything</h2>
            <p className="muted small">It sees your plan, workouts, food, readiness and competitions{toolsOk ? ', and it can log food, adjust today, swap exercises or add a meet for you' : ''}. It uses your Claude plan.</p>
          </section>
        )}
        {turns.map((t, i) => (
          <div key={i} className={'bubble ' + t.role}>
            <div className="bubble-text">{t.text}</div>
            {t.actions?.map((a) => (
              <div key={a} className="bubble-action">
                ✓ {a}
              </div>
            ))}
          </div>
        ))}
        {live != null && (
          <div className="bubble assistant">
            <div className="bubble-text">{live || 'Thinking…'}</div>
          </div>
        )}
        <div ref={end} />
      </div>
      {turns.length === 0 && (
        <div className="chips wrap suggest">
          {SUGGESTIONS.map((q) => (
            <button key={q} className="chip" onClick={() => send(q)} disabled={busy}>
              {q}
            </button>
          ))}
        </div>
      )}
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <textarea
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send(draft);
            }
          }}
          placeholder="Message your coach"
          aria-label="Message your coach"
        />
        {busy ? (
          <button className="btn" type="button" onClick={() => ctl.current?.abort()}>
            Stop
          </button>
        ) : (
          <button className="btn primary" type="submit" disabled={!draft.trim()}>
            Send
          </button>
        )}
      </form>
    </Page>
  );
}
