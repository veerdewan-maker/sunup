// Bridge to the Claude app. When Sunup runs as a Claude artifact, `window.claude` exists and the page can
// ask Claude (on the viewer's own Claude plan, no API key) and save files. On GitHub Pages it is absent,
// so every feature here hides itself.

interface SampleError {
  code: string;
  message: string;
  text?: string;
}
export type SampleInput = string | { role: 'user' | 'assistant'; content: string }[];
type SampleFn = ((input: SampleInput, opts?: Record<string, unknown>) => Promise<{ text: string }>) & {
  json: <T>(input: string, opts?: Record<string, unknown>) => Promise<T>;
  limits: () => Promise<{ images?: { maxCount: number; maxInputBytes: number; mediaTypes: string[] }; tools?: { maxCount: number } }>;
};
interface Downloads {
  save: (f: { filename: string; data: Blob | string }) => Promise<unknown>;
}
interface ClaudeRuntime {
  use: (name: string) => Promise<unknown>;
}

function runtime(): ClaudeRuntime | null {
  const c = (window as unknown as { claude?: ClaudeRuntime }).claude;
  return c && typeof c.use === 'function' ? c : null;
}

/** True when running inside the Claude app (as an artifact). */
export const inClaude = (): boolean => runtime() != null;

let samplePromise: Promise<SampleFn | null> | null = null;
export function getSample(): Promise<SampleFn | null> {
  const c = runtime();
  if (!c) return Promise.resolve(null);
  samplePromise ??= c.use('sample').then((s) => (s as SampleFn) ?? null, () => null);
  return samplePromise;
}

export async function getDownloads(): Promise<Downloads | null> {
  const c = runtime();
  if (!c) return null;
  try {
    return ((await c.use('downloads')) as Downloads) ?? null;
  } catch {
    return null;
  }
}

export interface EstimateItem {
  name: string;
  portion: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}
export interface Estimate {
  items: EstimateItem[];
  confidence: 'low' | 'medium' | 'high';
  note: string;
}

export function estimatePrompt(description: string, photos: number | boolean, units: 'kg' | 'lb'): string {
  const n = typeof photos === 'boolean' ? (photos ? 1 : 0) : photos;
  return [
    'You estimate the nutrition of a meal for a food-logging app used by athletes.',
    n === 0
      ? 'There is no photo; work from the description.'
      : n === 1
        ? 'A photo of the meal is attached.'
        : `${n} photos of the same meal are attached (for example from above and from the side, or a nutrition label). Use them together; do not count the same food twice.`,
    n > 0 ? 'Judge portion size from the plate, cutlery, hands or packaging in the photo. If a nutrition label is visible, use its numbers for that item.' : '',
    description.trim() ? `The person describes it as: """${description.trim().slice(0, 600)}"""` : 'There is no description.',
    'List each distinct food on the plate with a realistic portion size, and estimate calories and macros for that portion.',
    'Use the description to correct what the photo cannot show (oil, sauces, portion, brand). If a portion is unclear, assume a normal single serving.',
    `Write portions in ${units === 'lb' ? 'US units (oz, cups, tbsp) with grams in brackets' : 'grams or ml'}.`,
    'If the photo does not show food, return an empty items list and explain in note.',
    'Reply with only JSON in this shape:',
    '{"items":[{"name":"Grilled chicken breast","portion":"150 g","kcal":248,"protein":46,"carbs":0,"fat":5}],"confidence":"medium","note":"One short sentence on what was assumed."}',
    'kcal is a whole number; protein, carbs and fat are grams. confidence is low, medium or high.',
  ]
    .filter(Boolean)
    .join('\n');
}

const num = (v: unknown) => {
  const x = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(x) && x >= 0 ? Math.round(x * 10) / 10 : 0;
};

/** Checks and tidies Claude's answer, since nothing about it is guaranteed. */
export function cleanEstimate(raw: unknown): Estimate {
  const r = (raw ?? {}) as { items?: unknown; confidence?: unknown; note?: unknown };
  const items = (Array.isArray(r.items) ? r.items : [])
    .slice(0, 12)
    .map((it) => {
      const o = (it ?? {}) as Record<string, unknown>;
      return {
        name: String(o.name ?? '').trim().slice(0, 80) || 'Food',
        portion: String(o.portion ?? '').trim().slice(0, 40),
        kcal: Math.round(num(o.kcal)),
        protein: num(o.protein),
        carbs: num(o.carbs),
        fat: num(o.fat),
      };
    })
    .filter((it) => it.kcal > 0 || it.protein + it.carbs + it.fat > 0);
  const c = String(r.confidence ?? '').toLowerCase();
  return {
    items,
    confidence: c === 'high' || c === 'low' ? c : 'medium',
    note: String(r.note ?? '').trim().slice(0, 240),
  };
}

export function errorText(e: unknown): string | null {
  const code = (e as SampleError)?.code;
  switch (code) {
    case 'cancelled':
      return null;
    case 'not_granted':
    case 'sampling_disabled':
      return 'Claude is not allowed for this app. You can allow it from the artifact menu, or log the food by hand.';
    case 'rate_limited':
      return 'You have hit a Claude usage limit for now. Try again later, or log it by hand.';
    case 'image_rejected':
      return 'That photo could not be used. Try a different one (JPEG or PNG).';
    case 'refused':
      return 'Claude could not estimate that. Try a clearer photo or a short description.';
    case 'invalid_json':
    case 'empty_completion':
      return 'The estimate did not come back in a usable form. Tap Estimate to try again.';
    case 'session_expired':
      return 'Please sign in to Claude again, then try once more.';
    default:
      return 'Something went wrong reaching Claude. Check your connection and try again.';
  }
}
