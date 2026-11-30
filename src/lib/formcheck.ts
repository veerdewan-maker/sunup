import type { Exercise, FormCheck } from '../types';

/** Grabs evenly spaced still frames from a phone video, small enough to send to Claude. */
export async function videoFrames(file: Blob, count: number, maxSide = 768): Promise<Blob[]> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  try {
    await new Promise<void>((res, rej) => {
      video.onloadedmetadata = () => res();
      video.onerror = () => rej(new Error('video'));
      setTimeout(() => rej(new Error('timeout')), 15000);
    });
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth || maxSide, video.videoHeight || maxSide));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((video.videoWidth || maxSide) * scale));
    canvas.height = Math.max(1, Math.round((video.videoHeight || maxSide) * scale));
    const ctx = canvas.getContext('2d')!;
    const out: Blob[] = [];
    for (let i = 0; i < count; i++) {
      // Skip the very start and end, where people are usually walking up or reaching for the phone.
      const t = dur * (0.12 + (0.76 * i) / Math.max(1, count - 1));
      await new Promise<void>((res) => {
        video.onseeked = () => res();
        video.currentTime = Math.min(t, Math.max(0, dur - 0.05));
        setTimeout(res, 3000);
      });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const b = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.82));
      if (b) out.push(b);
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
    video.removeAttribute('src');
  }
}

export function formCheckPrompt(ex: Exercise, frames: number, note: string, about: string): string {
  return [
    `You are an experienced strength and conditioning coach checking an athlete's form on: ${ex.name}.`,
    `About them: ${about}.`,
    `How the exercise should look: ${ex.how}`,
    frames > 1 ? `The ${frames} images are still frames from one video of the set, in time order.` : 'The image is a photo of them doing it.',
    note.trim() ? `They say: """${note.trim().slice(0, 300)}"""` : '',
    'Judge only what you can actually see. If the angle or framing hides something important, say so instead of guessing.',
    'Give at most 3 fixes, most important first. Each cue is a short phrase they can think during the rep (for example "chest up, push the floor away").',
    'If anything looks risky for injury, put it in safety; otherwise safety is null. Never diagnose an injury.',
    'If the images do not show this exercise being done, return an empty good and fixes list and explain in summary.',
    'Reply with only JSON:',
    '{"summary":"One or two sentences on the overall rep.","good":["Depth is below parallel"],"fixes":[{"issue":"Knees cave in on the way up","cue":"Spread the floor","why":"Keeps the load on the hips and protects the knees"}],"safety":null,"angle":"What camera angle would show more, or null"}',
  ]
    .filter(Boolean)
    .join('\n');
}

export interface FormResult {
  summary: string;
  good: string[];
  fixes: { issue: string; cue: string; why: string }[];
  safety: string | null;
  angle: string | null;
}

const str = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);

export function cleanForm(raw: unknown): FormResult {
  const r = (raw ?? {}) as Record<string, unknown>;
  const opt = (v: unknown) => (v == null || String(v).trim() === '' || String(v).toLowerCase() === 'null' ? null : str(v, 300));
  return {
    summary: str(r.summary, 400) || 'No summary came back.',
    good: (Array.isArray(r.good) ? r.good : []).map((x) => str(x, 160)).filter(Boolean).slice(0, 4),
    fixes: (Array.isArray(r.fixes) ? r.fixes : [])
      .map((f) => {
        const o = (f ?? {}) as Record<string, unknown>;
        return { issue: str(o.issue, 160), cue: str(o.cue, 80), why: str(o.why, 200) };
      })
      .filter((f) => f.issue)
      .slice(0, 3),
    safety: opt(r.safety),
    angle: opt(r.angle),
  };
}

export function lastCheck(checks: FormCheck[] | undefined, exId: string): FormCheck | null {
  const list = (checks ?? []).filter((c) => c.exId === exId);
  return list[list.length - 1] ?? null;
}
