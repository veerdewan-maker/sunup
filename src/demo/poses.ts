import type { Exercise } from '../types';

/**
 * Joint angles for the demo figure, in degrees. Positive means flexion (forward / bending),
 * so the same numbers read naturally: hip 90 = thigh lifted level, knee 90 = shin bent back.
 */
export interface Pose {
  /** Whole-body pitch: + tips the body forward around the pelvis, -90 lies face up, 90 face down. */
  lean: number;
  /** Whole-body roll to the side (side plank). */
  roll: number;
  /** Whole-body turn. */
  yaw: number;
  /** Chest bend forward relative to the pelvis, and twist. */
  spine: number;
  twist: number;
  neck: number;
  hipL: number; hipR: number;
  hipAbdL: number; hipAbdR: number;
  kneeL: number; kneeR: number;
  /** + toes up, - point (calf raise). */
  ankleL: number; ankleR: number;
  /** Shoulder: flex 180 = straight overhead; abd 90 = arm out to the side; rot + = forearm turns out. */
  shL: number; shR: number;
  shAbdL: number; shAbdR: number;
  shRotL: number; shRotR: number;
  elbL: number; elbR: number;
  /** Lift off the ground in metres (jumps) and sideways shift (bounds). */
  air: number;
  shift: number;
}

export const NEUTRAL: Pose = {
  lean: 0, roll: 0, yaw: 0, spine: 0, twist: 0, neck: 0,
  hipL: 0, hipR: 0, hipAbdL: 0, hipAbdR: 0, kneeL: 0, kneeR: 0, ankleL: 0, ankleR: 0,
  shL: 0, shR: 0, shAbdL: 8, shAbdR: 8, shRotL: 0, shRotR: 0, elbL: 8, elbR: 8,
  air: 0, shift: 0,
};

/** Shorthand keys that set both sides at once. */
type Both = { hip?: number; hipAbd?: number; knee?: number; ankle?: number; sh?: number; shAbd?: number; shRot?: number; elb?: number };
export type PoseIn = Partial<Pose> & Both;

export function pose(p: PoseIn): Pose {
  const out: Pose = { ...NEUTRAL };
  const pairs: [keyof Both, keyof Pose, keyof Pose][] = [
    ['hip', 'hipL', 'hipR'], ['hipAbd', 'hipAbdL', 'hipAbdR'], ['knee', 'kneeL', 'kneeR'], ['ankle', 'ankleL', 'ankleR'],
    ['sh', 'shL', 'shR'], ['shAbd', 'shAbdL', 'shAbdR'], ['shRot', 'shRotL', 'shRotR'], ['elb', 'elbL', 'elbR'],
  ];
  for (const [k, l, r] of pairs) if (p[k] != null) out[l] = out[r] = p[k]!;
  for (const [k, v] of Object.entries(p)) if (k in NEUTRAL && v != null) (out as unknown as Record<string, number>)[k] = v as number;
  return out;
}

export type Prop = 'barBack' | 'barHands' | 'dumbbells' | 'kettlebell' | 'bench' | 'pullBar' | 'box' | 'band';

export interface Demo {
  /** Key poses; the animation moves through them and back to the start. */
  frames: Pose[];
  /** Seconds for one full rep. */
  seconds: number;
  /** What touches the floor (or bar) and stays put. */
  anchor: 'ground' | 'hands';
  props: Prop[];
  /** Camera angle around the body in degrees (0 = front, 90 = side view from the figure's left). */
  view: number;
  /** Holds (planks, stretches) breathe gently instead of moving through reps. */
  hold?: boolean;
  /** Seated on a bench or box. */
  seated?: boolean;
  /** Height of the bar the hands hold, for hanging and dipping moves. */
  barY?: number;
}

const d = (frames: PoseIn[], o: Partial<Omit<Demo, 'frames'>> = {}): Demo => ({
  frames: frames.map(pose),
  seconds: 2.6,
  anchor: 'ground',
  props: [],
  view: 60,
  ...o,
});

const STAND: PoseIn = {};
const PRONE_PLANK: PoseIn = { lean: 90, sh: 90, elb: 0, ankle: 30 };

// ---------- Movement library ----------

const squat = (deep = 110): PoseIn => ({ lean: 40, spine: 5, hip: 40 + deep - 10, knee: deep + 10, ankle: 30, hipAbd: 12 });
const SQUAT = d([STAND, squat()], { seconds: 3 });
const GOBLET = d([{ sh: 15, elb: 135, shAbd: 10 }, { ...squat(), sh: 40, elb: 135, shAbd: 10 }], { seconds: 3, props: ['kettlebell'] });

const HINGE = d([STAND, { lean: 75, hip: 75, knee: 18, ankle: 5, sh: 75 }], { seconds: 3 });
const DEADLIFT = d([{ lean: 55, hip: 95, knee: 70, ankle: 25, sh: 55 }, STAND], { seconds: 3 });
const SL_RDL = d([STAND, { lean: 80, hipL: 80, kneeL: 15, hipR: -5, sh: 80 }], { seconds: 3.2 });
const GOOD_MORNING = d([{ sh: 150, shAbd: 70, elb: 150 }, { lean: 70, hip: 70, knee: 15, sh: 150, shAbd: 70, elb: 150 }], { seconds: 3 });
const SWING = d([{ lean: 60, hip: 80, knee: 35, ankle: 15, sh: 40 }, { lean: -5, hip: -5, sh: 95 }], { seconds: 1.6 });

const LUNGE = d([STAND, { hipL: 85, kneeL: 90, ankleL: 15, hipR: -25, kneeR: 95, ankleR: -40, lean: 5 }], { seconds: 3, view: 90 });
const STEP_UP = d([{ hipL: 70, kneeL: 75, ankleL: 10 }, STAND], { seconds: 2.4, view: 90, props: ['box'] });

const PUSHUP = d([PRONE_PLANK, { ...PRONE_PLANK, sh: 25, shAbd: 45, elb: 95 }], { seconds: 2.4, view: 90 });
const BENCH = d([{ lean: -90, sh: 90, shAbd: 12, elb: 0, hip: 5, knee: 90, hipAbd: 15 }, { lean: -90, sh: 15, shAbd: 60, elb: 95, hip: 5, knee: 90, hipAbd: 15 }], { seconds: 2.6, view: 80, props: ['bench'] });
const OHP = d([{ sh: 25, shAbd: 55, elb: 140 }, { sh: 175, shAbd: 10, elb: 5 }], { seconds: 2.4, view: 30 });
const PIKE_PUSHUP = d([{ lean: 120, hip: 110, sh: 175, elb: 0, ankle: 30 }, { lean: 120, hip: 110, sh: 150, shAbd: 25, elb: 90, ankle: 30, spine: 10 }], { seconds: 2.6, view: 90 });

const ROW = d([{ lean: 50, hip: 55, knee: 20, sh: 50 }, { lean: 50, hip: 55, knee: 20, sh: -15, elb: 95, shAbd: 15 }], { seconds: 2.2, view: 90 });
const PULLUP = d([{ sh: 175, shAbd: 15, elb: 5, hip: 15, knee: 25 }, { sh: 60, shAbd: 50, elb: 135, hip: 20, knee: 30 }], { seconds: 2.6, anchor: 'hands', props: ['pullBar'], view: 30 });

const FLY = d([{ lean: -90, sh: 90, elb: 15, hip: 5, knee: 90, hipAbd: 15 }, { lean: -90, sh: 10, shAbd: 80, elb: 20, hip: 5, knee: 90, hipAbd: 15 }], { seconds: 2.6, view: 20, props: ['bench'] });
const LAT_RAISE = d([STAND, { shAbd: 85, elb: 10 }], { seconds: 2.2, view: 0 });
const REAR_DELT = d([{ lean: 60, hip: 65, knee: 20, sh: 65 }, { lean: 60, hip: 65, knee: 20, sh: 65, shAbd: 80, elb: 15 }], { seconds: 2.2, view: 0 });
const CURL = d([{ elb: 5 }, { elb: 140 }], { seconds: 2, view: 70 });
const TRICEP = d([{ sh: 165, elb: 140, shAbd: 10 }, { sh: 170, elb: 5, shAbd: 10 }], { seconds: 2, view: 80 });
const PUSHDOWN = d([{ sh: 5, elb: 100, lean: 10 }, { sh: 5, elb: 5, lean: 10 }], { seconds: 2, view: 80 });

const LEG_EXT = d([{ hip: 90, knee: 90, sh: 10 }, { hip: 90, knee: 5, sh: 10 }], { seconds: 2.2, view: 90, seated: true, props: ['bench'] });
const LEG_CURL = d([{ lean: 90, sh: 160, elb: 60 }, { lean: 90, sh: 160, elb: 60, knee: 110 }], { seconds: 2.2, view: 90 });
const NORDIC = d([{ hip: 0, knee: 90, ankle: -40, sh: 30, elb: 80 }, { lean: 60, hip: -5, knee: 30, ankle: -40, sh: 60, elb: 70 }], { seconds: 3.4, view: 90 });
const BRIDGE = d([{ lean: -90, hip: 80, knee: 100, sh: 10, shAbd: 25 }, { lean: -80, hip: 5, knee: 95, sh: 10, shAbd: 25 }], { seconds: 2.4, view: 90 });
const HIP_THRUST = d([{ lean: -60, hip: 95, knee: 95, sh: 10, shAbd: 30 }, { lean: -90, hip: 0, knee: 90, sh: 10, shAbd: 30 }], { seconds: 2.4, view: 90, props: ['bench'] });
const CALF = d([STAND, { ankle: -35 }], { seconds: 1.8, view: 90 });

const PLANK = d([{ lean: 90, sh: 90, elb: 90, ankle: 30 }, { lean: 88, sh: 92, elb: 90, ankle: 30, hip: 3 }], { seconds: 3, view: 90, hold: true });
const SIDE_PLANK = d([{ roll: 72, shAbdR: 80, elbR: 90, shAbdL: 5, elbL: 5 }, { roll: 70, shAbdR: 82, elbR: 90, shAbdL: 5, elbL: 5 }], { seconds: 3, view: 0, hold: true });
const HOLLOW = d([{ lean: -80, spine: 20, neck: 20, hip: 25, sh: 170, elb: 5 }, { lean: -80, spine: 22, neck: 20, hip: 28, sh: 170, elb: 5 }], { seconds: 3, view: 90, hold: true });
const ARCH = d([{ lean: 100, spine: -15, neck: -15, hip: -20, sh: 160, elb: 5 }, { lean: 100, spine: -18, neck: -15, hip: -22, sh: 162, elb: 5 }], { seconds: 3, view: 90, hold: true });
const CRUNCH = d([{ lean: -90, hip: 70, knee: 90, sh: 170, elb: 120 }, { lean: -90, spine: 35, hip: 70, knee: 90, sh: 170, elb: 120 }], { seconds: 2, view: 90 });
const LEG_RAISE = d([{ lean: -90, sh: 10, shAbd: 20 }, { lean: -90, hip: 90, sh: 10, shAbd: 20 }], { seconds: 2.6, view: 90 });
const HANG_RAISE = d([{ sh: 175, shAbd: 15, elb: 5 }, { sh: 175, shAbd: 15, elb: 5, hip: 95 }], { seconds: 2.6, anchor: 'hands', props: ['pullBar'], view: 90 });
const DEAD_BUG = d(
  [{ lean: -90, sh: 90, hip: 90, knee: 90 }, { lean: -90, shL: 170, shR: 90, hipR: 15, kneeR: 10, hipL: 90, kneeL: 90 }, { lean: -90, sh: 90, hip: 90, knee: 90 }, { lean: -90, shR: 170, shL: 90, hipL: 15, kneeL: 10, hipR: 90, kneeR: 90 }],
  { seconds: 4, view: 70 },
);
const V_UP = d([{ lean: -90, sh: 170, elb: 5 }, { lean: -45, spine: 20, hip: 95, sh: 95, elb: 5 }], { seconds: 2.2, view: 90 });
const PIKE_COMP = d([{ lean: -10, hip: 95, sh: 10, elb: 5, ankle: -20 }, { lean: -14, hip: 110, sh: 12, elb: 5, ankle: -20, air: 0.03 }], { seconds: 2.4, view: 90 });
const TWIST = d([{ lean: -40, hip: 60, knee: 80, sh: 45, elb: 70, twist: 35 }, { lean: -40, hip: 60, knee: 80, sh: 45, elb: 70, twist: -35 }], { seconds: 2, view: 20 });
const PALLOF = d([{ sh: 20, elb: 110, knee: 10, hip: 10, twist: 0 }, { sh: 85, elb: 5, knee: 10, hip: 10 }], { seconds: 2.6, view: 30, props: ['band'] });
const CARRY = d(
  [{ hipL: 25, kneeL: 10, hipR: -15, kneeR: 15 }, { hipL: -15, kneeL: 15, hipR: 25, kneeR: 10 }],
  { seconds: 1.2, view: 60, props: ['dumbbells'] },
);
const COPENHAGEN = d([{ roll: 72, shAbdR: 80, elbR: 90, shAbdL: 5, elbL: 5, hipAbdL: 8 }, { roll: 70, shAbdR: 82, elbR: 90, shAbdL: 5, elbL: 5, hipAbdL: 8 }], { seconds: 3, view: 0, hold: true, props: ['bench'] });

// Jumps: frame 0 = dip, 1 = top of the jump.
const ARM_SWING_JUMP = d(
  [{ lean: 35, hip: 75, knee: 75, ankle: 25, sh: -45, elb: 10 }, { sh: 175, elb: 5, ankle: -30, air: 0.35 }, { lean: 15, hip: 45, knee: 50, ankle: 20, sh: 60 }],
  { seconds: 1.8, view: 70 },
);
const SQUAT_JUMP = d([{ ...squat(80), sh: 60, elb: 90 }, { ankle: -30, air: 0.3, sh: 40, elb: 90 }], { seconds: 1.6, view: 70 });
const TUCK_JUMP = d([{ lean: 25, hip: 55, knee: 60, ankle: 20, sh: -30 }, { hip: 115, knee: 130, ankle: -20, sh: 40, elb: 90, air: 0.45 }], { seconds: 1.4, view: 80 });
const HURDLE = d(
  [{ hipL: 25, hipR: -10, sh: 20 }, { hipL: 90, kneeL: 90, ankleR: -30, sh: 160, air: 0.08 }, { lean: 30, hip: 70, knee: 70, ankle: 25, sh: -40 }, { sh: 175, ankle: -30, air: 0.35 }],
  { seconds: 2.4, view: 90 },
);
const DROP_LAND = d([{ air: 0.4, hipL: 20, kneeL: 15, sh: 20 }, { lean: 30, hip: 70, knee: 75, ankle: 25, sh: 45, elb: 20 }], { seconds: 2, view: 70, props: ['box'] });
const BROAD = d([{ lean: 50, hip: 85, knee: 70, ankle: 25, sh: -50 }, { lean: 20, hip: 60, knee: 40, sh: 120, air: 0.3 }], { seconds: 1.8, view: 90 });
const LATERAL = d([{ shift: -0.3, hipL: 40, kneeL: 45, kneeR: 70, hipR: 10, lean: 25, hipAbdR: 10 }, { shift: 0.3, hipR: 40, kneeR: 45, kneeL: 70, hipL: 10, lean: 25, hipAbdL: 10 }], { seconds: 1.8, view: 0 });
const POGO = d([{ ankle: -5, knee: 5 }, { ankle: -30, air: 0.12 }], { seconds: 0.6, view: 70 });
const SPRINT = d(
  [{ lean: 25, hipL: 70, kneeL: 90, hipR: -25, kneeR: 30, shL: -40, shR: 60, elb: 90 }, { lean: 25, hipR: 70, kneeR: 90, hipL: -25, kneeL: 30, shR: -40, shL: 60, elb: 90, air: 0.05 }],
  { seconds: 0.8, view: 90 },
);

const WOODCHOP = d([{ sh: 150, shAbd: 0, elb: 5, twist: 40, yaw: 10 }, { lean: 25, hip: 35, knee: 35, sh: 50, elb: 5, twist: -40, yaw: -10 }], { seconds: 2, view: 20 });
const ROT_LUNGE = d([STAND, { hipL: 85, kneeL: 90, hipR: -25, kneeR: 95, ankleR: -40, sh: 90, elb: 5, twist: 45 }], { seconds: 3, view: 40 });

const EXT_ROT = d([{ elb: 90, shRot: -10, shAbd: 5 }, { elb: 90, shRot: 75, shAbd: 5 }], { seconds: 2, view: 35, props: ['band'] });
const YTW = d(
  [{ lean: 70, hip: 75, knee: 15, sh: 70 }, { lean: 70, hip: 75, knee: 15, sh: 160, shAbd: 35 }, { lean: 70, hip: 75, knee: 15, sh: 75, shAbd: 85 }, { lean: 70, hip: 75, knee: 15, sh: 70, shAbd: 80, elb: 90, shRot: 40 }],
  { seconds: 4, view: 30 },
);
const SCAP = d([{ ...PRONE_PLANK, spine: 3 }, { ...PRONE_PLANK, spine: -5 }], { seconds: 1.8, view: 90 });
const WALL_SLIDE = d([{ shAbd: 85, elb: 90, shRot: 80 }, { shAbd: 165, elb: 15, shRot: 80 }], { seconds: 2.6, view: 0 });

const PIKE_STRETCH = d([{ lean: -10, hip: 95, sh: 60, elb: 5, ankle: 15 }, { lean: 25, spine: 25, neck: 15, hip: 120, sh: 90, elb: 5, ankle: 15 }], { seconds: 4, view: 90, hold: true });
const PANCAKE = d([{ lean: -10, hip: 95, hipAbd: 45, sh: 50 }, { lean: 25, spine: 20, hip: 120, hipAbd: 45, sh: 100, elb: 5 }], { seconds: 4, view: 30, hold: true });
const PASS_THROUGH = d([{ sh: 20, shAbd: 25, elb: 0 }, { sh: 180, shAbd: 30, elb: 0 }, { sh: 250, shAbd: 25, elb: 0 }], { seconds: 3, view: 80, props: ['band'] });
const OVERHEAD_REACH = d([{ lean: 30, hip: 30, sh: 150, elb: 5 }, { lean: 50, hip: 45, sh: 175, elb: 5, spine: -10 }], { seconds: 3.4, view: 90, hold: true });
const HIP_FLEXOR = d([{ hipL: 80, kneeL: 90, hipR: -10, kneeR: 90, ankleR: -40, sh: 0 }, { hipL: 95, kneeL: 100, hipR: -30, kneeR: 95, ankleR: -40, sh: 160, shAbd: 5 }], { seconds: 3.4, view: 90, hold: true });
const ANKLE_ROCK = d([{ hipL: 80, kneeL: 95, hipR: 0, kneeR: 90, ankleR: -40, ankleL: 10 }, { hipL: 75, kneeL: 115, ankleL: 30, hipR: 0, kneeR: 90, ankleR: -40, lean: 8 }], { seconds: 2.4, view: 90 });
const SEATED_PRESS = d([{ hip: 90, knee: 90, sh: 25, shAbd: 55, elb: 140 }, { hip: 90, knee: 90, sh: 175, shAbd: 10, elb: 5 }], { seconds: 2.4, view: 30, seated: true, props: ['bench'] });
const LEG_PRESS = d([{ lean: -55, hip: 120, knee: 110, sh: 20 }, { lean: -55, hip: 60, knee: 10, sh: 20 }], { seconds: 2.6, view: 90 });

const BY_ID: Record<string, Demo> = {
  'front-squat': d([{ sh: 85, shAbd: 20, elb: 150 }, { ...squat(), sh: 95, shAbd: 20, elb: 150 }], { seconds: 3, props: ['barHands'] }),
  'leg-press': LEG_PRESS,
  'hack-squat': LEG_PRESS,
  'goblet-squat': GOBLET,
  'kb-goblet-squat': GOBLET,
  'tempo-squat': { ...SQUAT, seconds: 4.5 },
  deadlift: DEADLIFT,
  'kb-deadlift': { ...DEADLIFT, props: ['kettlebell'] },
  'kb-swing': { ...SWING, props: ['kettlebell'] },
  'sl-rdl': SL_RDL,
  'bw-good-morning': GOOD_MORNING,
  'band-good-morning': GOOD_MORNING,
  'back-extension': HINGE,
  'db-step-up': { ...STEP_UP, props: ['box', 'dumbbells'] },
  'step-up': STEP_UP,
  'bulgarian-split-squat': LUNGE,
  'push-up': PUSHUP,
  'decline-push-up': PUSHUP,
  'band-push-up': PUSHUP,
  'db-floor-press': { ...BENCH, props: ['dumbbells'] },
  'kb-floor-press': { ...BENCH, props: ['kettlebell'] },
  'pike-push-up': PIKE_PUSHUP,
  'elevated-pike-push-up': PIKE_PUSHUP,
  'machine-shoulder-press': SEATED_PRESS,
  'hanging-leg-raise': HANG_RAISE,
  'cable-crunch': CRUNCH,
  'dead-bug': DEAD_BUG,
  'lying-leg-raise': LEG_RAISE,
  'bicycle-crunch': CRUNCH,
  plank: PLANK,
  'side-plank': SIDE_PLANK,
  'russian-twist': TWIST,
  'hollow-hold': HOLLOW,
  'arch-hold': ARCH,
  'v-up': V_UP,
  'pike-compression': PIKE_COMP,
  'pallof-press': PALLOF,
  'band-pallof-press': PALLOF,
  'copenhagen-plank': COPENHAGEN,
  'farmer-carry': CARRY,
  'cmj-arm-swing': ARM_SWING_JUMP,
  'box-jump': { ...ARM_SWING_JUMP, props: ['box'] },
  'hurdle-step-jump': HURDLE,
  'drop-landing': DROP_LAND,
  'squat-jump': SQUAT_JUMP,
  'broad-jump': BROAD,
  'lateral-bound': LATERAL,
  'tuck-jump': TUCK_JUMP,
  'pogo-hops': POGO,
  'sprint-start': SPRINT,
  'rotational-lunge': ROT_LUNGE,
  'ytw-raise': YTW,
  'scap-pushup': SCAP,
  'wall-slide': WALL_SLIDE,
  'pike-stretch': PIKE_STRETCH,
  'pancake-stretch': PANCAKE,
  'shoulder-dislocate': PASS_THROUGH,
  'overhead-reach': OVERHEAD_REACH,
  'hip-flexor-stretch': HIP_FLEXOR,
  'ankle-rock': ANKLE_ROCK,
  'nordic-curl': NORDIC,
  'sliding-leg-curl': BRIDGE,
  'glute-bridge': BRIDGE,
  'sl-glute-bridge': d([{ lean: -90, hipL: 80, kneeL: 100, hipR: 80, kneeR: 10, sh: 10, shAbd: 25 }, { lean: -80, hipL: 5, kneeL: 95, hipR: 5, kneeR: 10, sh: 10, shAbd: 25 }], { seconds: 2.4, view: 90 }),
  'db-glute-bridge': { ...BRIDGE, props: ['dumbbells'] },
  'triceps-pushdown': PUSHDOWN,
  'band-pushdown': PUSHDOWN,
  'skull-crusher': d([{ lean: -90, hip: 5, knee: 90, hipAbd: 15, sh: 100, elb: 5 }, { lean: -90, hip: 5, knee: 90, hipAbd: 15, sh: 110, elb: 120 }], { seconds: 2.4, view: 80, props: ['bench'] }),
  'close-grip-bench': d([{ lean: -90, sh: 90, elb: 0, hip: 5, knee: 90, hipAbd: 15 }, { lean: -90, sh: 10, shAbd: 20, elb: 100, hip: 5, knee: 90, hipAbd: 15 }], { seconds: 2.6, view: 80, props: ['bench'] }),
  dips: d([{ sh: -10, elb: 5, knee: 70, hip: 10 }, { lean: 15, sh: -55, elb: 95, knee: 70, hip: 25 }], { seconds: 2.4, view: 90, anchor: 'hands', barY: 1.35 }),
  'diamond-push-up': PUSHUP,
  'wide-push-up': PUSHUP,
  'db-kickback': d([{ lean: 60, hip: 65, knee: 20, sh: -25, elb: 95 }, { lean: 60, hip: 65, knee: 20, sh: -35, elb: 5 }], { seconds: 2, view: 90, props: ['dumbbells'] }),
  'cable-fly': d([{ lean: 10, sh: 80, shAbd: 75, elb: 15 }, { lean: 10, sh: 90, shAbd: 5, elb: 15 }], { seconds: 2.4, view: 20 }),
  'band-fly': d([{ lean: 10, sh: 80, shAbd: 75, elb: 15 }, { lean: 10, sh: 90, shAbd: 5, elb: 15 }], { seconds: 2.4, view: 20, props: ['band'] }),
  'pec-deck': d([{ hip: 90, knee: 90, sh: 85, shAbd: 75, elb: 30 }, { hip: 90, knee: 90, sh: 90, shAbd: 5, elb: 30 }], { seconds: 2.4, view: 20, seated: true, props: ['bench'] }),
  'heel-elevated-goblet-squat': GOBLET,
  'wall-sit': d([{ hip: 90, knee: 90, sh: 5 }, { hip: 92, knee: 92, sh: 5 }], { seconds: 3, view: 90, hold: true }),
  'seated-leg-curl': d([{ hip: 90, knee: 5, sh: 10 }, { hip: 90, knee: 100, sh: 10 }], { seconds: 2.2, view: 90, seated: true, props: ['bench'] }),
  'db-pullover': d([{ lean: -90, hip: 5, knee: 90, hipAbd: 15, sh: 175, elb: 15 }, { lean: -90, hip: 5, knee: 90, hipAbd: 15, sh: 85, elb: 15 }], { seconds: 2.6, view: 80, props: ['bench', 'kettlebell'] }),
  'kb-pullover': d([{ lean: -90, sh: 175, elb: 15, hip: 60, knee: 90 }, { lean: -90, sh: 85, elb: 15, hip: 60, knee: 90 }], { seconds: 2.6, view: 80, props: ['kettlebell'] }),
  'cable-row': d([{ hip: 85, knee: 20, sh: 85, elb: 5, lean: -5 }, { hip: 85, knee: 20, sh: -10, elb: 100, lean: -10 }], { seconds: 2.4, view: 90, seated: true }),
  'machine-row': d([{ hip: 85, knee: 80, sh: 85, elb: 5 }, { hip: 85, knee: 80, sh: -10, elb: 100, lean: -5 }], { seconds: 2.4, view: 90, seated: true, props: ['bench'] }),
  'face-pull': d([{ sh: 85, elb: 5 }, { sh: 80, shAbd: 55, elb: 110, shRot: 55 }], { seconds: 2.2, view: 30 }),
  'band-pull-apart': d([{ sh: 90, elb: 5, shAbd: 5 }, { sh: 10, shAbd: 88, elb: 5 }], { seconds: 2, view: 0, props: ['band'] }),
  'reverse-pec-deck': d([{ hip: 90, knee: 90, sh: 90, elb: 10 }, { hip: 90, knee: 90, sh: 10, shAbd: 88, elb: 10 }], { seconds: 2.2, view: 0, seated: true, props: ['bench'] }),
  'prone-y-raise': YTW,
  'prone-w-raise': REAR_DELT,
  'cable-pull-through': SWING,
  'chair-dip': d([{ hip: 85, knee: 10, sh: -40, elb: 5, lean: -5 }, { hip: 85, knee: 10, sh: -70, elb: 90, lean: -5 }], { seconds: 2.4, view: 90, props: ['bench'] }),
};

const BY_PATTERN: Record<Exercise['pattern'], Demo> = {
  squat: SQUAT,
  hinge: HINGE,
  lunge: LUNGE,
  hpush: BENCH,
  vpush: OHP,
  hpull: ROW,
  vpull: PULLUP,
  chestIso: FLY,
  latRaise: LAT_RAISE,
  rearDelt: REAR_DELT,
  biceps: CURL,
  triceps: TRICEP,
  quadIso: LEG_EXT,
  hamIso: LEG_CURL,
  glute: HIP_THRUST,
  calves: CALF,
  core: PLANK,
  plyo: SQUAT_JUMP,
  rotate: WOODCHOP,
  shoulder: EXT_ROT,
  mobility: PIKE_STRETCH,
};

/** The animation for an exercise, with equipment props that match what it uses. */
export function demoFor(ex: Exercise): Demo {
  const base = BY_ID[ex.id] ?? BY_PATTERN[ex.pattern];
  const props = new Set<Prop>(base.props);
  const needs = new Set(ex.needs);
  if (BY_ID[ex.id]) {
    // Hand-made demos already carry their own props; only add a bar for barbell lifts.
    if (needs.has('bb') && !props.has('barBack')) props.add('barHands');
  } else if (ex.pattern === 'squat' || ex.pattern === 'lunge') {
    if (needs.has('bb')) props.add('barBack');
    else if (needs.has('db')) props.add('dumbbells');
    else if (needs.has('kb')) props.add('kettlebell');
  } else if (['hinge', 'hpull', 'biceps', 'latRaise', 'rearDelt', 'calves'].includes(ex.pattern)) {
    if (needs.has('bb')) props.add('barHands');
    else if (needs.has('db')) props.add('dumbbells');
    else if (needs.has('kb')) props.add('kettlebell');
  } else if (ex.pattern === 'hpush' || ex.pattern === 'vpush' || ex.pattern === 'chestIso' || ex.pattern === 'triceps') {
    if (needs.has('bb')) props.add('barHands');
    else if (needs.has('db')) props.add('dumbbells');
    else if (needs.has('kb')) props.add('kettlebell');
  }
  if (ex.pattern === 'hpush' && !needs.has('bench') && !BY_ID[ex.id]) {
    // Push-ups and floor presses happen on the floor.
    return needs.size === 0 || needs.has('band') ? PUSHUP : { ...base, props: [...props].filter((p) => p !== 'bench') };
  }
  if (needs.has('band') && !props.has('band')) props.add('band');
  if (needs.has('bench') && !props.has('bench') && !props.has('box') && (ex.pattern === 'hpush' || ex.pattern === 'chestIso')) props.add('bench');
  return { ...base, props: [...props] };
}
